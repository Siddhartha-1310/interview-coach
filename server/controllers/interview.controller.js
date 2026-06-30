const Session = require('../models/Session');
const aiService = require('../services/ai.service');
const codeRunner = require('../services/codeRunner.service');
const Resume = require('../models/Resume');
const User = require('../models/User');
const {
  sendSessionCompleteEmail,
  sendCodingResultEmail,
  sendTerminationEmail
} = require('../services/email.service');

const generateQuestions = async (req, res) => { res.status(200).json({ questions: [] }); };

const buildConfig = (session) => ({
  interviewMode: session.interviewMode || 'Mixed Full Interview',
  difficulty: session.difficulty || 'Medium',
  emphasis: session.emphasis || 'Balanced',
  durationTarget: session.durationTarget || 20,
  jobRole: session.jobRole || 'Software Engineer',
  interviewStyle: session.interviewStyle || 'Standard',
  jdGapAnalysis: session.jdGapAnalysis || null
});

const validateGeneratedQuestion = async (config, generatedQuestion, session) => {
  // Guardrails
  if (config.interviewMode === 'HR / Behavioral' && (generatedQuestion.shouldOpenCodeEditor || generatedQuestion.questionType === 'coding')) {
    console.log("[GUARDRAIL] Rejecting coding question in HR mode.");
    generatedQuestion.shouldOpenCodeEditor = false;
    generatedQuestion.questionType = 'behavioral';
    generatedQuestion.question = "Can you share a time when you had to work closely with someone whose personality was very different from yours?";
  }
  
  if (config.interviewMode === 'Coding Round' && session.answers.length >= 2 && session.answers.filter(a => a.type === 'coding').length === 0) {
    console.log("[GUARDRAIL] Forcing coding question in Coding Round.");
    generatedQuestion.shouldOpenCodeEditor = true;
    generatedQuestion.questionType = 'coding';
    generatedQuestion.codingLanguage = 'python';
  }

  // Schema fix for coding
  if (generatedQuestion.shouldOpenCodeEditor || generatedQuestion.questionType === 'coding') {
    generatedQuestion.shouldOpenCodeEditor = true;
    generatedQuestion.codingLanguage = 'python';
    
    if (!generatedQuestion.problemStatement) {
      generatedQuestion.problemStatement = generatedQuestion.question || "Write a python function to solve the problem.";
    }
    if (!generatedQuestion.functionSignature) {
      generatedQuestion.functionSignature = "def solve(nums):";
    }
    if (!generatedQuestion.sampleTestCases || generatedQuestion.sampleTestCases.length === 0) {
      generatedQuestion.sampleTestCases = [
        { id: "s1", input: "[1,2]", expectedOutput: "3", explanation: "1+2=3" },
        { id: "s2", input: "[0]", expectedOutput: "0", explanation: "0=0" }
      ];
    }
    if (!generatedQuestion.hiddenTestCases || generatedQuestion.hiddenTestCases.length === 0) {
      generatedQuestion.hiddenTestCases = [
        { id: "h1", input: "[10,20]", expectedOutput: "30" },
        { id: "h2", input: "[-1,1]", expectedOutput: "0" }
      ];
    }
  }

  return generatedQuestion;
};

const startSession = async (req, res) => {
  try {
    const { 
      resumeId, 
      jobRole, 
      monitoringEnabled,
      interviewMode = "Mixed Full Interview",
      difficulty = "Medium",
      emphasis = "Balanced",
      durationTarget = 20,
      jobDescriptionText = "",
      interviewStyle = "Standard"
    } = req.body;
    
    const userId = req.user.userId;

    if (!resumeId || !jobRole) {
      return res.status(400).json({ message: 'Missing resumeId or jobRole' });
    }

    const resume = await Resume.findOne({ _id: resumeId, userId });
    if (!resume) {
      return res.status(404).json({ message: 'Resume not found' });
    }

    const config = { interviewMode, difficulty, emphasis, durationTarget, jobRole, interviewStyle };
    console.log(`[DEBUG INTERVIEW] Starting Session:`, config);

    let jdGapAnalysis = {
      matchedSkills: [],
      missingSkills: [],
      probableInterviewFocus: [],
      suggestedPrepAreas: []
    };

    if (jobDescriptionText.trim()) {
      jdGapAnalysis = await aiService.analyzeGap(resume.extractedText, jobDescriptionText);
      config.jdGapAnalysis = jdGapAnalysis;
    }

    const insights = await aiService.analyzeResume(resume.extractedText, config);

    const session = new Session({
      userId,
      resumeId,
      jobRole,
      interviewMode,
      difficulty,
      emphasis,
      durationTarget,
      jobDescriptionText,
      interviewStyle,
      jdGapAnalysis,
      questions: [insights.openingQuestion],
      currentQuestionIndex: 0,
      currentQuestionText: insights.openingQuestion,
      monitoringEnabled: !!monitoringEnabled,
      interviewInsights: {
        candidateSummary: insights.candidateSummary,
        skills: insights.skills,
        experience: insights.experience,
        projects: insights.projects,
        strengths: insights.strengths,
        focusAreas: insights.focusAreas,
        suggestedTopics: insights.suggestedTopics
      },
      activeResumeSnapshot: {
        originalName: resume.originalName,
        extractedText: resume.extractedText
      },
      conversationHistory: [],
      dialogueState: {
        currentStage: 'initial',
        activeCodingQuestion: null
      }
    });

    await session.save();

    res.status(201).json({ 
      sessionId: session._id, 
      openingQuestion: insights.openingQuestion,
      interviewInsights: session.interviewInsights,
      jdGapAnalysis,
      settings: config
    });
  } catch (error) {
    console.error('Start Session Error:', error);
    res.status(500).json({ message: 'Server error while starting session' });
  }
};

const processTurn = async (req, res) => {
  try {
    const { sessionId, transcript } = req.body;
    const userId = req.user.userId;

    if (!sessionId || !transcript) {
      return res.status(400).json({ message: 'Missing sessionId or transcript' });
    }

    const session = await Session.findOne({ _id: sessionId, userId });
    if (!session) return res.status(404).json({ message: 'Session not found' });

    const config = buildConfig(session);

    // Handle explicit coding request
    const codeKeywords = ["open editor", "open code editor", "let me code", "i want to code", "show editor", "give me editor", "ready to code", "coding"];
    const cleanTranscript = transcript.toLowerCase();
    
    if (codeKeywords.some(kw => cleanTranscript.includes(kw))) {
      let activeQ = session.dialogueState.activeCodingQuestion;
      if (!activeQ || !activeQ.sampleTestCases || activeQ.sampleTestCases.length === 0) {
        activeQ = await validateGeneratedQuestion(config, {
          question: session.currentQuestionText,
          questionType: 'coding',
          shouldOpenCodeEditor: true
        }, session);
        session.dialogueState.activeCodingQuestion = activeQ;
        await session.save();
      }

      return res.status(200).json({
        action: "coding",
        reply: "Sure, opening the code editor now.",
        currentQuestion: session.currentQuestionText,
        nextQuestion: activeQ,
        scoreResult: null,
        codeReview: null,
        shouldAdvance: false,
        sessionEnded: false,
        finalSummary: null
      });
    }

    session.conversationHistory.push({
      role: "user",
      message: transcript,
      timestamp: new Date()
    });

    console.log(`[DEBUG INTERVIEW] Classifying Turn... Config: Mode=${config.interviewMode}, Diff=${config.difficulty}`);
    const classification = await aiService.classifyInterviewTurn({
      currentQuestion: session.currentQuestionText,
      userTranscript: transcript,
      conversationHistory: session.conversationHistory,
      dialogueState: session.dialogueState,
      config
    });

    session.dialogueState.lastUserIntent = classification.intent;

    let responseAction = {
      action: "conversational",
      reply: classification.assistantReply || "Take your time.",
      currentQuestion: session.currentQuestionText,
      nextQuestion: null,
      scoreResult: null,
      codeReview: null,
      shouldAdvance: false,
      sessionEnded: false,
      finalSummary: null
    };

    // Handle extension requests first
    if (classification.intent === "extension_request") {
      let extCount = session.extensionsGranted || 0;
      if (extCount >= 2) {
        classification.intent = 'end_request';
        classification.assistantReply = "I've given you a couple of extra rounds already. Let's wrap up now.";
      } else {
        session.extensionsGranted = extCount + 1;
        session.durationTarget += 5;
        
        responseAction.action = "conversational";
        responseAction.reply = classification.assistantReply || "Of course, let's keep going. We have a few more minutes.";
        session.conversationHistory.push({ role: "ai", message: responseAction.reply });
        
        // Ensure we generate the next question
        session.dialogueState.currentStage = 'interviewing';
        classification.shouldScore = false;
        
        let nextQ = await aiService.generateNextQuestion({
          config,
          previousQuestions: session.questions,
          answers: session.answers,
          conversationHistory: session.conversationHistory,
          dialogueState: session.dialogueState,
          interviewInsights: session.interviewInsights
        });
        
        nextQ = await validateGeneratedQuestion(config, nextQ, session);

        session.questions.push(nextQ.question);
        session.currentQuestionIndex += 1;
        session.currentQuestionText = nextQ.question;
        session.dialogueState.currentStage = nextQ.interviewStage || session.dialogueState.currentStage;
        session.conversationHistory.push({ role: "ai", message: nextQ.question });
        
        if (nextQ.shouldOpenCodeEditor) {
          session.dialogueState.activeCodingQuestion = nextQ;
        }

        responseAction.action = nextQ.shouldOpenCodeEditor ? "open_code_editor" : "next_question";
        responseAction.nextQuestion = nextQ;
        responseAction.shouldAdvance = true;

        if (nextQ.shouldConclude) {
          session.dialogueState.currentStage = 'wrap_up';
        }
        
        await session.save();
        return res.status(200).json(responseAction);
      }
    }

    // If we were waiting for a final candidate question
    if (session.status === 'in_progress' && session.dialogueState.currentStage === 'wrap_up') {
      if (classification.intent === 'final_question') {
        session.candidateQuestionsAsked.push(transcript);
        
        session.answers.push({
          questionIndex: session.currentQuestionIndex,
          question: "Candidate Final Question",
          answer: transcript,
          answerType: "candidate_question",
          rawTranscript: transcript,
          timestamps: { answerCompletedAt: new Date() }
        });
        
        responseAction.action = "end";
        responseAction.reply = classification.assistantReply || "Great question. I'll pass that along. That concludes our interview today. Thank you for your time!";
        responseAction.sessionEnded = true;
        session.status = "completed";
      } else {
        responseAction.action = "end";
        responseAction.reply = "Alright, that concludes our interview today. Thank you for your time and we will be in touch!";
        responseAction.sessionEnded = true;
        session.status = "completed";
      }
      
      const conclusionData = await aiService.generateInterviewConclusion(config, session.answers, session.conversationHistory);
      session.finalConclusion = conclusionData.finalConclusion;
      session.interviewSummary = conclusionData.interviewSummary;

      let ts = 0, cs = 0, bs = 0, ps = 0, count = 0;
      session.answers.forEach(a => { 
        if (a.score) { 
          ts += a.technicalScore || a.score; 
          cs += a.communicationScore || a.score;
          bs += a.behavioralScore || a.score;
          ps += a.problemSolvingScore || a.score;
          count++; 
        } 
      });
      if (count > 0) {
        session.overallAverageScore = Number(((ts+cs+bs+ps)/(4*count)).toFixed(1));
        session.overallTechnicalScore = Number((ts/count).toFixed(1));
        session.overallCommunicationScore = Number((cs/count).toFixed(1));
        session.overallBehavioralScore = Number((bs/count).toFixed(1));
        session.overallProblemSolvingScore = Number((ps/count).toFixed(1));
      }

      session.conversationHistory.push({ role: "ai", message: responseAction.reply });
      await session.save();

      // ── Fire-and-forget session complete email ──
      User.findById(userId).select('name email').lean()
        .then(user => { if (user) sendSessionCompleteEmail(user, session.toObject ? session.toObject() : session); })
        .catch(err => console.error('[Email] Failed to fetch user for session email:', err.message));

      return res.status(200).json(responseAction);
    }

    if (classification.intent === "repeat_request") {
      responseAction.action = "repeat";
      responseAction.reply = classification.assistantReply || `Sure. The question was: ${session.currentQuestionText}`;
      session.answers.push({
        questionIndex: session.currentQuestionIndex,
        question: session.currentQuestionText,
        answer: transcript,
        answerType: "repeat_request",
        rawTranscript: transcript
      });
      session.conversationHistory.push({ role: "ai", message: responseAction.reply });
    
    } else if (classification.intent === "clarification_request") {
      responseAction.action = "clarify";
      responseAction.reply = classification.assistantReply || "Let me clarify...";
      session.answers.push({
        questionIndex: session.currentQuestionIndex,
        question: session.currentQuestionText,
        answer: transcript,
        answerType: "clarification",
        rawTranscript: transcript
      });
      session.conversationHistory.push({ role: "ai", message: responseAction.reply });
    
    } else if (classification.intent === "skip_request") {
      session.answers.push({
        questionIndex: session.currentQuestionIndex,
        question: session.currentQuestionText,
        answer: transcript,
        answerType: "skip",
        rawTranscript: transcript
      });
      session.conversationHistory.push({ role: "system", message: "User skipped the question." });
      
      let nextQ = await aiService.generateNextQuestion({
        config,
        previousQuestions: session.questions,
        answers: session.answers,
        conversationHistory: session.conversationHistory,
        dialogueState: session.dialogueState,
        interviewInsights: session.interviewInsights
      });
      
      nextQ = await validateGeneratedQuestion(config, nextQ, session);

      session.questions.push(nextQ.question);
      session.currentQuestionIndex += 1;
      session.currentQuestionText = nextQ.question;
      session.dialogueState.currentStage = nextQ.interviewStage || session.dialogueState.currentStage;
      session.conversationHistory.push({ role: "ai", message: nextQ.question });
      
      if (nextQ.shouldOpenCodeEditor) {
        session.dialogueState.activeCodingQuestion = nextQ;
      }

      responseAction.action = nextQ.shouldOpenCodeEditor ? "open_code_editor" : "skip";
      responseAction.reply = "Alright, let's skip that one. " + (nextQ.shouldOpenCodeEditor ? "Here is a coding challenge." : "");
      responseAction.nextQuestion = nextQ;
      responseAction.shouldAdvance = true;

      if (nextQ.shouldConclude) {
        session.dialogueState.currentStage = 'wrap_up';
      }
    
    } else if (classification.intent === "end_request") {
      session.status = "ended_early";
      let count = session.answers.filter(a => a.score).length;
      if (count > 0) session.overallAverageScore = session.answers.reduce((acc, curr) => acc + (curr.score||0), 0) / count;
      
      responseAction.action = "end";
      responseAction.reply = "Okay, we will stop here. Thank you for your time.";
      responseAction.sessionEnded = true;
      session.conversationHistory.push({ role: "ai", message: responseAction.reply });

      // ── Fire-and-forget ended_early session email ──
      User.findById(userId).select('name email').lean()
        .then(user => { if (user) sendSessionCompleteEmail(user, session.toObject ? session.toObject() : session); })
        .catch(err => console.error('[Email] Failed to fetch user for ended_early email:', err.message));
    
    } else if (classification.intent === "partial_answer") {
      if (classification.shouldGenerateFollowUp && classification.assistantReply) {
        responseAction.action = "follow_up";
        responseAction.reply = classification.assistantReply;
        session.conversationHistory.push({ role: "ai", message: classification.assistantReply });
      } else {
        classification.shouldScore = true;
      }
    }
    
    if (classification.shouldScore) {
      console.log(`[DEBUG INTERVIEW] Scoring Answer... Emphasis=${config.emphasis}`);
      const evalResult = await aiService.scoreAnswer({
        question: session.currentQuestionText,
        answer: classification.extractedAnswer || transcript,
        conversationHistory: session.conversationHistory,
        config,
        interviewInsights: session.interviewInsights
      });

      const answerObj = {
        questionIndex: session.currentQuestionIndex,
        question: session.currentQuestionText,
        answer: classification.extractedAnswer || transcript,
        rawTranscript: transcript,
        answerType: "voice",
        score: evalResult.score,
        communicationScore: evalResult.communicationScore,
        technicalScore: evalResult.technicalScore,
        behavioralScore: evalResult.behavioralScore,
        problemSolvingScore: evalResult.problemSolvingScore,
        label: evalResult.label,
        feedback: evalResult.feedback,
        improvements: evalResult.improvements,
        redFlags: evalResult.redFlags,
        timestamps: { answerCompletedAt: new Date() }
      };

      const existingUnscored = session.answers.find(a => a.questionIndex === session.currentQuestionIndex && !a.score && a.answerType === "voice");
      if (existingUnscored) {
        Object.assign(existingUnscored, answerObj);
      } else {
        session.answers.push(answerObj);
      }

      session.conversationHistory.push({ role: "ai", type: "feedback", message: evalResult.feedback });

      console.log(`[DEBUG INTERVIEW] Generating Next Question... Stage=${session.dialogueState.currentStage}`);
      let nextQ = await aiService.generateNextQuestion({
        config,
        previousQuestions: session.questions,
        answers: session.answers,
        conversationHistory: session.conversationHistory,
        dialogueState: session.dialogueState,
        interviewInsights: session.interviewInsights
      });

      nextQ = await validateGeneratedQuestion(config, nextQ, session);
      
      console.log(`[DEBUG INTERVIEW] Next Question OK: Type=${nextQ.questionType}, Editor=${nextQ.shouldOpenCodeEditor}, Conclude=${nextQ.shouldConclude}`);

      session.questions.push(nextQ.question);
      session.currentQuestionIndex += 1;
      session.currentQuestionText = nextQ.question;
      session.dialogueState.currentStage = nextQ.interviewStage || session.dialogueState.currentStage;
      session.conversationHistory.push({ role: "ai", message: nextQ.question });

      if (nextQ.shouldConclude) {
        session.dialogueState.currentStage = 'wrap_up';
      }

      if (nextQ.shouldOpenCodeEditor) {
        session.dialogueState.activeCodingQuestion = nextQ;
      }

      responseAction.action = nextQ.shouldOpenCodeEditor ? "open_code_editor" : "scored";
      responseAction.scoreResult = answerObj;
      responseAction.reply = evalResult.feedback;
      responseAction.nextQuestion = nextQ;
      responseAction.shouldAdvance = true;
    }

    await session.save();
    res.status(200).json(responseAction);
  } catch (error) {
    console.error('Process Turn Error:', error);
    res.status(500).json({ message: 'Server error while processing turn' });
  }
};

const runCode = async (req, res) => {
  try {
    const { sessionId, code, language } = req.body;
    const userId = req.user.userId;

    if (!sessionId || !code) return res.status(400).json({ message: 'Missing fields' });
    console.log("[runCode] sessionId:", sessionId);

    const session = await Session.findOne({ _id: sessionId, userId });
    if (!session) return res.status(404).json({ message: 'Session not found' });

    const activeQuestion = session.dialogueState.activeCodingQuestion;
    console.log("[runCode] activeCodingQuestion title:", activeQuestion?.title || activeQuestion?.questionType);
    if (!activeQuestion) return res.status(400).json({ message: 'No active coding question found' });

    const sampleTests = activeQuestion.sampleTestCases || [];
    
    // Run ONLY against sample tests
    const runResults = await codeRunner.runCode(code, language, sampleTests, activeQuestion.functionSignature);

    session.codingAttempts.push({
      questionIndex: session.currentQuestionIndex,
      code,
      language,
      action: "run",
      sampleTestSummary: {
        passed: runResults.summary.passed,
        total: sampleTests.length
      }
    });
    await session.save();

    res.status(200).json({ runResults });
  } catch (error) {
    console.error('Run Code Error:', error);
    res.status(500).json({ message: 'Server error while running code' });
  }
};

const submitCode = async (req, res) => {
  try {
    const { sessionId, questionIndex, question, code, language } = req.body;
    const userId = req.user.userId;

    if (!sessionId || !code || !language) {
      return res.status(400).json({ message: 'Missing required fields' });
    }

    const session = await Session.findOne({ _id: sessionId, userId });
    if (!session) return res.status(404).json({ message: 'Session not found' });

    const config = buildConfig(session);
    const activeQuestion = session.dialogueState.activeCodingQuestion;
    if (!activeQuestion) return res.status(400).json({ message: 'No active coding question found' });

    const sampleTests = activeQuestion.sampleTestCases || [];
    const hiddenTests = activeQuestion.hiddenTestCases || [];

    // 1. Execute Code
    const sampleResults = await codeRunner.runCode(code, language, sampleTests, activeQuestion.functionSignature);
    const hiddenResults = await codeRunner.runCode(code, language, hiddenTests, activeQuestion.functionSignature);

    const totalSample = sampleTests.length;
    const passedSample = sampleResults.summary.passed;
    const totalHidden = hiddenTests.length;
    const passedHidden = hiddenResults.summary.passed;
    const overallPassRate = (passedSample + passedHidden) / (totalSample + totalHidden);

    const runSummary = { totalSample, passedSample, totalHidden, passedHidden, overallPassRate };

    session.codingAttempts.push({
      questionIndex,
      code,
      language,
      action: "submit",
      sampleTestSummary: { passed: passedSample, total: totalSample }
    });

    // 2. AI Code Review
    const codeReview = await aiService.reviewCode({
      questionObj: activeQuestion,
      code,
      language,
      config,
      sampleResults,
      hiddenResults,
      summary: runSummary
    });

    const answerObj = {
      questionIndex,
      question,
      answerType: "coding",
      type: "coding",
      code,
      language,
      codeReview,
      sampleTestResults: sampleResults.results,
      hiddenTestSummary: { passed: passedHidden, total: totalHidden },
      score: codeReview.codeScore,
      problemSolvingScore: codeReview.codeScore,
      technicalScore: codeReview.codeScore,
      timestamps: { answerCompletedAt: new Date() }
    };
    session.answers.push(answerObj);

    session.conversationHistory.push({
      role: "user",
      type: "code_submission",
      message: `Submitted ${language} code. Pass Rate: ${(overallPassRate*100).toFixed(0)}%`
    });

    session.conversationHistory.push({
      role: "ai",
      type: "code_review",
      message: codeReview.codeFeedback
    });

    // 3. Generate Next Question
    let nextQ = await aiService.generateNextQuestion({
      config,
      previousQuestions: session.questions,
      answers: session.answers,
      conversationHistory: session.conversationHistory,
      dialogueState: session.dialogueState,
      interviewInsights: session.interviewInsights
    });

    nextQ = await validateGeneratedQuestion(config, nextQ, session);

    session.questions.push(nextQ.question);
    session.currentQuestionIndex += 1;
    session.currentQuestionText = nextQ.question;
    session.dialogueState.currentStage = nextQ.interviewStage || session.dialogueState.currentStage;
    session.conversationHistory.push({ role: "ai", message: nextQ.question });

    if (nextQ.shouldConclude) {
      session.dialogueState.currentStage = 'wrap_up';
    }
    
    if (nextQ.shouldOpenCodeEditor) {
      session.dialogueState.activeCodingQuestion = nextQ;
    }

    await session.save();

    // ── Fire-and-forget coding result email ──
    User.findById(userId).select('name email').lean()
      .then(user => { if (user) sendCodingResultEmail(user, session.toObject ? session.toObject() : session, answerObj); })
      .catch(err => console.error('[Email] Failed to fetch user for coding result email:', err.message));

    const fallbackString = `Your solution passed ${passedSample} out of ${totalSample} sample tests and ${passedHidden} out of ${totalHidden} hidden tests. Score: ${codeReview.codeScore} out of 10.`;
    const spokenSummary = codeReview.spokenSummary || fallbackString;
    
    console.log("[submitCode] spokenSummary:", spokenSummary);
    console.log("[submitCode] response being sent:", { codeScore: codeReview.codeScore, passedSample, passedHidden });

    res.status(200).json({
      action: "scored",
      reply: codeReview.codeFeedback,
      spokenSummary: spokenSummary,
      shouldContinueInterview: true,
      nextAction: "continue_to_next_question",
      currentQuestion: question,
      nextQuestion: nextQ,
      scoreResult: null,
      codeReview,
      shouldAdvance: true,
      sessionEnded: false,
      finalSummary: null
    });
  } catch (error) {
    console.error('Submit Code Error:', error);
    res.status(500).json({ message: 'Server error while reviewing code' });
  }
};

const submitAnswer = async (req, res) => {
  res.status(400).json({ message: 'Deprecated. Use /process-turn' });
};

const recordMonitorEvent = async (req, res) => {
  try {
    const { sessionId, type, questionIndex, note, count } = req.body;
    const userId = req.user.userId;

    const session = await Session.findOne({ _id: sessionId, userId });
    if (!session) return res.status(404).json({ message: 'Session not found' });

    if (type === "tab_switch") {
      session.tabSwitchWarnings = count || ((session.tabSwitchWarnings || 0) + 1);
      session.tabSwitchTimestamps.push(Date.now());
    } else {
      session.violationEvents.push({ type, questionIndex, note, timestamp: Date.now() });
      session.violationCount += 1;
    }

    await session.save();
    res.status(200).json({ violationCount: session.violationCount, tabSwitchWarnings: session.tabSwitchWarnings });
  } catch (error) {
    console.error('Record Monitor Event Error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const terminateSession = async (req, res) => {
  try {
    const { sessionId, reason } = req.body;
    const userId = req.user.userId;

    const session = await Session.findOne({ _id: sessionId, userId });
    if (!session) return res.status(404).json({ message: 'Session not found' });

    session.status = "terminated";
    session.terminationReason = reason || "Terminated by system";
    session.terminatedReason = reason || "Terminated by system";

    let totalScore = 0, count = 0;
    session.answers.forEach(a => { if (a.score) { totalScore += a.score; count++; } });
    if (count > 0) session.overallAverageScore = Number((totalScore / count).toFixed(1));

    await session.save();

    // ── Fire-and-forget termination email ──
    User.findById(userId).select('name email').lean()
      .then(user => { if (user) sendTerminationEmail(user, session.toObject ? session.toObject() : session); })
      .catch(err => console.error('[Email] Failed to fetch user for termination email:', err.message));

    res.status(200).json({ session });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

const finishSession = async (req, res) => {
  try {
    const { sessionId } = req.body;
    const userId = req.user.userId;

    const session = await Session.findOne({ _id: sessionId, userId });
    if (!session) return res.status(404).json({ message: 'Session not found' });

    session.status = "completed";

    let totalScore = 0, count = 0;
    session.answers.forEach(a => { if (a.score) { totalScore += a.score; count++; } });
    if (count > 0) session.overallAverageScore = Number((totalScore / count).toFixed(1));

    await session.save();

    // ── Fire-and-forget session complete email ──
    User.findById(userId).select('name email').lean()
      .then(user => { if (user) sendSessionCompleteEmail(user, session.toObject ? session.toObject() : session); })
      .catch(err => console.error('[Email] Failed to fetch user for finish session email:', err.message));

    res.status(200).json({ session });
  } catch (error) {
    console.error('Finish Session Error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const getSessions = async (req, res) => {
  try {
    const userId = req.user.userId;
    const sessions = await Session.find({ userId }).sort({ createdAt: -1 });
    res.status(200).json({ sessions });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

const getSession = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    const session = await Session.findOne({ _id: id, userId });
    if (!session) return res.status(404).json({ message: 'Session not found' });

    res.status(200).json({ session });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

const generateSummary = async (req, res) => {
  try {
    const userId = req.user.userId;
    const sessions = await Session.find({ userId, status: { $in: ['completed', 'ended_early'] } });
    
    if (!sessions || sessions.length === 0) {
      return res.status(400).json({ message: "No completed sessions found to summarize." });
    }

    const sessionDataForAi = sessions.map(s => ({
      date: s.createdAt,
      jobRole: s.jobRole,
      mode: s.interviewMode,
      difficulty: s.difficulty,
      overallScore: s.overallAverageScore,
      candidateQuestionsAsked: s.candidateQuestionsAsked,
      answers: s.answers.map(a => ({
        question: a.question,
        score: a.score,
        label: a.label,
        improvements: a.improvements
      }))
    }));

    const summary = await aiService.generateOverallSummary(sessionDataForAi);
    
    res.status(200).json({ summary });
  } catch (error) {
    console.error('Generate Summary Error:', error);
    res.status(500).json({ message: 'Server error while generating summary' });
  }
};

module.exports = {
  generateQuestions,
  startSession,
  processTurn,
  runCode,
  submitCode,
  submitAnswer,
  recordMonitorEvent,
  terminateSession,
  finishSession,
  getSessions,
  getSession,
  generateSummary
};
