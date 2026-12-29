const { providerError } = require('../services/groqSession');
const Session = require('../models/Session');
const aiService = require('../services/ai.service');
const { summarize } = require('../utils/scoring');
const Resume = require('../models/Resume');
const User = require('../models/User');
const {
  sendSessionCompleteEmail,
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
  
  if (typeof generatedQuestion.question !== 'string' || !generatedQuestion.question.trim()) {
    throw new Error('Missing interview question');
  }
  generatedQuestion.shouldConclude = generatedQuestion.shouldConclude === true;
  generatedQuestion.shouldOpenCodeEditor = !generatedQuestion.shouldConclude &&
    (generatedQuestion.shouldOpenCodeEditor === true || generatedQuestion.questionType === 'coding');
  // Static review only. Never invent tests or expose evaluator notes.
  delete generatedQuestion.hiddenTestCases;
  delete generatedQuestion.evaluationNotes;
  if (generatedQuestion.shouldOpenCodeEditor) {
    generatedQuestion.codingLanguage = 'python';
    generatedQuestion.problemStatement ||= generatedQuestion.question;
    generatedQuestion.sampleTestCases = Array.isArray(generatedQuestion.sampleTestCases)
      ? generatedQuestion.sampleTestCases.filter(tc => typeof tc?.input === 'string' && typeof tc.expectedOutput === 'string')
      : [];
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
      conversationHistory: [{ role: "ai", message: insights.openingQuestion }],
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
    if (error?.status || error?.name?.startsWith('API')) return providerError(res, error);
    console.error('Start Session Error:', error);
    res.status(500).json({ message: 'Server error while starting session' });
  }
};

const processTurn = async (req, res) => {
  try {
    const { sessionId, transcript } = req.body;
    const userId = req.user.userId;

    if (!sessionId || typeof transcript !== "string" || !transcript.trim()) {
      return res.status(400).json({ message: 'Missing sessionId or transcript' });
    }

    const session = await Session.findOne({ _id: sessionId, userId });
    if (!session) return res.status(404).json({ message: 'Session not found' });
    if (session.status !== "in_progress") return res.status(409).json({ message: "Interview already ended" });
    if (req.body.questionIndex != null && req.body.questionIndex !== session.currentQuestionIndex) {
      return res.status(409).json({ message: "Question changed. Check your session before retrying." });
    }

    const config = buildConfig(session);

    const activeQ = session.dialogueState.activeCodingQuestion;
    if (activeQ && /^(?:please )?(?:open (?:the )?(?:code )?editor|let me code|ready to code)[.!?]*$/i.test(transcript.trim())) {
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
        session.dialogueState.partialAnswer = "";
        session.currentQuestionIndex += 1;
        session.currentQuestionText = nextQ.question;
        session.dialogueState.currentStage = nextQ.interviewStage || session.dialogueState.currentStage;
        session.conversationHistory.push({ role: "ai", message: nextQ.question });
        
        session.dialogueState.activeCodingQuestion = nextQ.shouldOpenCodeEditor ? nextQ : null;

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

      responseAction.finalSummary = summarize(session);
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
      responseAction.reply = `Sure. The question was: ${session.currentQuestionText}`;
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
      session.dialogueState.partialAnswer = "";
      session.currentQuestionIndex += 1;
      session.currentQuestionText = nextQ.question;
      session.dialogueState.currentStage = nextQ.interviewStage || session.dialogueState.currentStage;
      session.conversationHistory.push({ role: "ai", message: nextQ.question });
      
      session.dialogueState.activeCodingQuestion = nextQ.shouldOpenCodeEditor ? nextQ : null;

      responseAction.action = nextQ.shouldOpenCodeEditor ? "open_code_editor" : "skip";
      responseAction.reply = "Alright, let's skip that one. " + (nextQ.shouldOpenCodeEditor ? "Here is a coding challenge." : "");
      responseAction.nextQuestion = nextQ;
      responseAction.shouldAdvance = true;

      if (nextQ.shouldConclude) {
        session.dialogueState.currentStage = 'wrap_up';
      }
    
    } else if (classification.intent === "end_request") {
      session.status = "ended_early";
      responseAction.finalSummary = summarize(session);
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
        session.dialogueState.partialAnswer = [session.dialogueState.partialAnswer, transcript].filter(Boolean).join(' ');
        responseAction.action = "follow_up";
        responseAction.reply = classification.assistantReply;
        session.conversationHistory.push({ role: "ai", message: classification.assistantReply });
      } else {
        classification.shouldScore = true;
      }
    }
    
    if (classification.intent === "final_answer" || (classification.intent === "partial_answer" && responseAction.action !== "follow_up")) {
      console.log(`[DEBUG INTERVIEW] Scoring Answer... Emphasis=${config.emphasis}`);
      const fullAnswer = [session.dialogueState.partialAnswer, transcript].filter(Boolean).join(' ');
      const evalResult = await aiService.scoreAnswer({
        question: session.currentQuestionText,
        answer: fullAnswer,
        conversationHistory: session.conversationHistory,
        config,
        interviewInsights: session.interviewInsights
      });

      const answerObj = {
        historyIndex: session.conversationHistory.length - 1,
        questionIndex: session.currentQuestionIndex,
        question: session.currentQuestionText,
        answer: fullAnswer,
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

      const existingUnscored = session.answers.find(a => a.questionIndex === session.currentQuestionIndex && a.score == null && a.answerType === "voice");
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
      session.dialogueState.partialAnswer = "";
      session.currentQuestionIndex += 1;
      session.currentQuestionText = nextQ.question;
      session.dialogueState.currentStage = nextQ.interviewStage || session.dialogueState.currentStage;
      session.conversationHistory.push({ role: "ai", message: nextQ.question });

      if (nextQ.shouldConclude) {
        session.dialogueState.currentStage = 'wrap_up';
      }

      session.dialogueState.activeCodingQuestion = nextQ.shouldOpenCodeEditor ? nextQ : null;

      responseAction.action = nextQ.shouldOpenCodeEditor ? "open_code_editor" : "scored";
      responseAction.scoreResult = answerObj;
      responseAction.reply = evalResult.feedback;
      responseAction.nextQuestion = nextQ;
      responseAction.shouldAdvance = true;
    }

    await session.save();
    res.status(200).json(responseAction);
  } catch (error) {
    if (error?.status || error?.name?.startsWith('API')) return providerError(res, error);
    console.error('Process Turn Error:', error);
    res.status(500).json({ message: 'Server error while processing turn' });
  }
};

const runCode = (_req, res) => res.status(503).json({
  message: 'Execution unavailable. Submit for static AI review.'
});

const submitCode = async (req, res) => {
  try {
    const { sessionId, code, language } = req.body;
    const userId = req.user.userId;

    if (!sessionId || typeof code !== "string" || !code.trim() || language !== "python") {
      return res.status(400).json({ message: 'Missing required fields' });
    }

    const session = await Session.findOne({ _id: sessionId, userId });
    if (!session) return res.status(404).json({ message: 'Session not found' });
    if (session.status !== "in_progress") return res.status(409).json({ message: "Interview already ended" });
    if (req.body.questionIndex != null && req.body.questionIndex !== session.currentQuestionIndex) {
      return res.status(409).json({ message: "Question changed. Check your session before retrying." });
    }

    const config = buildConfig(session);
    const activeQuestion = session.dialogueState.activeCodingQuestion;
    if (!activeQuestion) return res.status(400).json({ message: 'No active coding question found' });

    const questionIndex = session.currentQuestionIndex;
    const question = activeQuestion.problemStatement || session.currentQuestionText;
    const review = await aiService.scoreAnswer({
      question, answer: code, config, isCode: true
    });
    const answerObj = {
      historyIndex: session.conversationHistory.length,
      questionIndex, question, answerType: 'coding', type: 'coding', language, code,
      score: review.score, technicalScore: review.technicalScore,
      problemSolvingScore: review.problemSolvingScore, label: review.label,
      feedback: 'Static review (code was not executed). ' + review.feedback,
      improvements: review.improvements, redFlags: review.redFlags,
      timestamps: { answerCompletedAt: new Date() }
    };
    session.answers.push(answerObj);
    session.codingAttempts.push({ questionIndex, code, language, action: 'submit' });
    session.conversationHistory.push(
      { role: 'user', type: 'code_submission', message: 'Submitted Python for static review' },
      { role: 'ai', type: 'code_review', message: answerObj.feedback }
    );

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
    session.dialogueState.partialAnswer = "";
    session.currentQuestionIndex += 1;
    session.currentQuestionText = nextQ.question;
    session.dialogueState.currentStage = nextQ.interviewStage || session.dialogueState.currentStage;
    session.conversationHistory.push({ role: "ai", message: nextQ.question });

    if (nextQ.shouldConclude) {
      session.dialogueState.currentStage = 'wrap_up';
    }
    
    session.dialogueState.activeCodingQuestion = nextQ.shouldOpenCodeEditor ? nextQ : null;

    await session.save();

    res.json({ action: "scored", reply: answerObj.feedback, nextQuestion: nextQ,
      scoreResult: answerObj, shouldAdvance: true, sessionEnded: false });
  } catch (error) {
    if (error?.status || error?.name?.startsWith('API')) return providerError(res, error);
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

    if (!session.monitoringEnabled || session.status !== "in_progress") return res.sendStatus(409);
    if (type === "tab_switch") {
      session.tabSwitchWarnings = (session.tabSwitchWarnings || 0) + 1;
      session.tabSwitchTimestamps.push(Date.now());
    } else {
      session.violationEvents.push({ type, questionIndex, note, timestamp: Date.now() });
      session.violationCount += 1;
    }

    await session.save();
    res.status(200).json({ violationCount: session.violationCount, tabSwitchWarnings: session.tabSwitchWarnings });
  } catch (error) {
    if (error?.status || error?.name?.startsWith('API')) return providerError(res, error);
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
    if (session.status !== "in_progress") return res.json({ session, finalSummary: summarize(session) });

    session.status = "terminated";
    session.terminationReason = reason || "Terminated by system";
    session.terminatedReason = reason || "Terminated by system";

    const finalSummary = summarize(session);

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
    if (session.status !== "in_progress") return res.json({ session, finalSummary: summarize(session) });

    session.status = "completed";

    const finalSummary = summarize(session);

    await session.save();

    // ── Fire-and-forget session complete email ──
    User.findById(userId).select('name email').lean()
      .then(user => { if (user) sendSessionCompleteEmail(user, session.toObject ? session.toObject() : session); })
      .catch(err => console.error('[Email] Failed to fetch user for finish session email:', err.message));

    res.status(200).json({ session, finalSummary });
  } catch (error) {
    if (error?.status || error?.name?.startsWith('API')) return providerError(res, error);
    console.error('Finish Session Error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const getSessions = async (req, res) => {
  try {
    const userId = req.user.userId;
    const sessions = await Session.find({ userId }).select('jobRole createdAt interviewMode difficulty interviewStyle status overallAverageScore jobDescriptionText').sort({ createdAt: -1 }).lean();
    for (const row of sessions) row.jobDescriptionText = Boolean(row.jobDescriptionText);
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
    if (error?.status || error?.name?.startsWith('API')) return providerError(res, error);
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
