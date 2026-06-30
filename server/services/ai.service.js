const { Groq } = require("groq-sdk");
require("dotenv").config();
const roleTemplates = require('../utils/roleTemplates');
const interviewStyleTemplates = require('../utils/interviewStyleTemplates');

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const DEFAULT_MODEL = "llama-3.3-70b-versatile";

const getJsonFromResponse = (text) => {
  try {
    const jsonStr = text.substring(text.indexOf('{'), text.lastIndexOf('}') + 1);
    return JSON.parse(jsonStr);
  } catch (e) {
    throw new Error('Failed to parse AI response as JSON. Raw output: ' + text);
  }
};

const formatHistory = (history) => {
  const trimmed = history.slice(-15);
  return trimmed.map(t => `${t.role.toUpperCase()}: ${t.message}`).join("\n");
};

const callGroq = async (systemMessage, userMessage) => {
  const completion = await groq.chat.completions.create({
    messages: [
      { role: "system", content: systemMessage },
      { role: "user", content: userMessage }
    ],
    model: DEFAULT_MODEL,
    temperature: 0.5,
  });
  return getJsonFromResponse(completion.choices[0]?.message?.content || "");
};

// -----------------------------------------------------------------------------
// CORE PROMPT BUILDERS
// -----------------------------------------------------------------------------

const buildSystemPrompt = (config) => {
  const { jobRole, interviewMode, difficulty, emphasis, durationTarget, interviewStyle, jdGapAnalysis } = config;
  
  const roleConfig = roleTemplates[jobRole] || roleTemplates["Generic HR"];
  const styleConfig = interviewStyleTemplates[interviewStyle] || interviewStyleTemplates["Standard"];
  
  let gapAnalysisContext = "";
  if (jdGapAnalysis && (jdGapAnalysis.missingSkills?.length > 0 || jdGapAnalysis.probableInterviewFocus?.length > 0)) {
    gapAnalysisContext = `
=== RESUME VS JD GAP ANALYSIS ===
- Missing Skills: ${jdGapAnalysis.missingSkills.join(', ')}
- Probable Focus Areas: ${jdGapAnalysis.probableInterviewFocus.join(', ')}
- Use this to target weak areas or explicitly ask about missing skills.
`;
  }

  return `You are Alex, a professional mock interviewer for the ${jobRole} role.
  
=== INTERVIEW CONTRACT ===
- You MUST follow the selected interviewMode: ${interviewMode}.
- You MUST adapt difficulty to: ${difficulty}.
- You MUST adapt evaluation emphasis to: ${emphasis}.
- You MUST maintain a realistic interviewer tone: concise, professional, conversational.
- You MUST ask one question at a time. NEVER dump multiple questions together.
- You MUST NOT switch modes randomly.
- You MUST NOT become a coach during the live interview except after candidate answers.
- You MUST conclude naturally when coverage is sufficient for a ${durationTarget} minute interview.

=== ROLE SPECIFICS (${jobRole}) ===
- Topics: ${roleConfig.topics?.join(', ')}
- Technical Focus: ${roleConfig.technicalFocus}
- Behavioral Focus: ${roleConfig.behavioralFocus}

=== INTERVIEW STYLE (${interviewStyle}) ===
- Tone: ${styleConfig.interviewerTone}
- Follow-up Intensity: ${styleConfig.followUpIntensity}
- Ambiguity Expectation: ${styleConfig.ambiguityLevel}
- Depth Expectation: ${styleConfig.depthExpectation}
${gapAnalysisContext}
=== MODE RULES ===
${getModeRules(interviewMode)}

=== DIFFICULTY RULES ===
${getDifficultyRules(difficulty)}

=== EMPHASIS RULES ===
${getEmphasisRules(emphasis)}
`;
};

const getModeRules = (mode) => {
  switch(mode) {
    case 'HR / Behavioral':
      return `- Ask behavioral and communication questions only.\n- DO NOT ask coding or system design questions.\n- Prioritize teamwork, ownership, conflict resolution, motivation, and leadership.`;
    case 'Resume Deep Dive':
      return `- Ask ONLY resume-grounded questions.\n- Focus on project decisions, impact, tradeoffs, and ownership.\n- DO NOT drift into generic DSA unless explicitly needed to test a specific claim.`;
    case 'Technical Fundamentals':
      return `- Ask technical oral questions.\n- Focus on APIs, databases, debugging, language/runtime features, and architecture basics.\n- NO full coding editor unless explicitly requested by the candidate.`;
    case 'Coding Round':
      return `- Prioritize coding questions and problem-solving.\n- Ask about their approach FIRST, then ask them to code.\n- Open the coding path naturally.\n- Avoid HR-style generic questions except for a very brief intro.`;
    case 'System Design':
      return `- Follow strict stages:\n  1. Clarify requirements\n  2. Scope & assumptions\n  3. High-level design\n  4. Components & data flow\n  5. Scaling & tradeoffs\n  6. Wrap-up\n- DO NOT ask random trivia. Track your stage carefully.`;
    case 'Mixed Full Interview':
    default:
      return `- Sequence should naturally flow: Intro -> Warm-up -> Technical/Coding/Design -> Closing.\n- Transitions should feel realistic and smooth.`;
  }
};

const getDifficultyRules = (difficulty) => {
  switch(difficulty) {
    case 'Easy': return `- Direct questions.\n- Lower ambiguity.\n- Simpler follow-ups and easier scope.`;
    case 'Hard': return `- High ambiguity.\n- Deeper, pressing follow-ups challenging vague answers.\n- Focus heavily on tradeoffs and edge cases.`;
    case 'Medium': 
    default: return `- Standard interview depth and pacing.`;
  }
};

const getEmphasisRules = (emphasis) => {
  switch(emphasis) {
    case 'Logical Reasoning': return `- Ask more "how would you break this down?" questions.\n- Ask structured reasoning follow-ups.`;
    case 'Communication': return `- Prioritize clarity, storytelling, and articulation.\n- Evaluate how well they explain complex topics simply.`;
    case 'Technical Depth': return `- Push for correctness, deep internal mechanisms, and precise tradeoffs.`;
    case 'Behavioral Confidence': return `- Focus on self-awareness, leadership presence, conflict handling, and decision-making confidence.`;
    case 'Balanced':
    default: return `- Balanced evaluation across all categories.`;
  }
};

// -----------------------------------------------------------------------------
// 1. ANALYZE RESUME & OPENING
// -----------------------------------------------------------------------------
const analyzeResume = async (resumeText, config) => {
  const { jobRole, interviewMode } = config;
  const trimmedResume = resumeText.slice(0, 3000);
  
  const systemMessage = `${buildSystemPrompt(config)}\nAnalyze the following resume:\nRESUME:\n${trimmedResume}\nReturn ONLY valid JSON. No markdown.`;

  const userMessage = `Extract structured insights. Based STRICTLY on the interview mode (${interviewMode}), generate a natural opening question that reflects this specific mode.

Opening Question Guidelines:
- HR / Behavioral: "Tell me about yourself and what kind of role you're looking for."
- Resume Deep Dive: Ask about one specific high-impact project from the resume.
- Technical Fundamentals: Brief intro, then jump straight into a core computer science or language fundamental.
- Coding Round: Short intro, then immediately setup the first coding challenge.
- System Design: Short intro, then immediately frame a high-level system design problem.
- Mixed: Simple intro then a brief resume-based warm-up.

Return JSON:
{
  "candidateSummary": "...",
  "skills": ["..."],
  "experience": "...",
  "projects": ["..."],
  "strengths": ["..."],
  "focusAreas": ["..."],
  "suggestedTopics": ["..."],
  "openingQuestion": "..."
}`;

  return await callGroq(systemMessage, userMessage);
};

const analyzeGap = async (resumeText, jdText) => {
  if (!jdText || jdText.trim() === "") {
    return {
      matchedSkills: [],
      missingSkills: [],
      probableInterviewFocus: [],
      suggestedPrepAreas: []
    };
  }

  const trimmedResume = resumeText.slice(0, 3000);
  const trimmedJD = jdText.slice(0, 3000);
  
  const systemMessage = `You are an expert technical recruiter analyzing a candidate's resume against a Job Description. Return ONLY valid JSON. No markdown.`;

  const userMessage = `RESUME:\n${trimmedResume}\n\nJOB DESCRIPTION:\n${trimmedJD}\n
Analyze the gap between the candidate's resume and the job description.
Return JSON:
{
  "matchedSkills": ["string"],
  "missingSkills": ["string"],
  "probableInterviewFocus": ["string"],
  "suggestedPrepAreas": ["string"]
}`;

  try {
    return await callGroq(systemMessage, userMessage);
  } catch (err) {
    console.error("Gap Analysis failed", err);
    return {
      matchedSkills: [],
      missingSkills: [],
      probableInterviewFocus: [],
      suggestedPrepAreas: []
    };
  }
};

// -----------------------------------------------------------------------------
// 2. CLASSIFY TURN
// -----------------------------------------------------------------------------
const classifyInterviewTurn = async ({ currentQuestion, userTranscript, conversationHistory, dialogueState, config }) => {
  const systemMessage = `${buildSystemPrompt(config)}\nReturn ONLY valid JSON.`;

  const userMessage = `Current Question: ${currentQuestion}
Recent conversation:
${formatHistory(conversationHistory)}

Evaluate this user transcript: "${userTranscript}"
Return JSON:
{
  "intent": "greeting|repeat_request|clarification_request|skip_request|end_request|extension_request|final_question|partial_answer|final_answer|unsure_or_stuck|off_topic",
  "confidence": 0.0-1.0,
  "extractedAnswer": "...",
  "assistantReply": "...",
  "shouldScore": true|false,
  "shouldAdvance": true|false,
  "shouldGenerateFollowUp": true|false
}

Intent rules (STRICT):
- transcript contains "extend" OR "more time" OR "more questions" OR "continue" OR "don't end" OR "not done" OR "few more" OR "can we go on" -> intent = "extension_request", shouldScore = false
- transcript contains "repeat" OR "again" -> intent = "repeat_request", shouldScore = false
- transcript contains "what do you mean" OR "clarify" -> intent = "clarification_request", shouldScore = false
- transcript contains "skip" OR "next question" -> intent = "skip_request", shouldScore = false
- transcript contains "stop" OR "end interview" -> intent = "end_request", shouldScore = false
- If we are in the wrap-up phase and the user asks a question -> intent = "final_question", shouldScore = false
- only set shouldScore = true when the user is answering the current question.`;

  return await callGroq(systemMessage, userMessage);
};

// -----------------------------------------------------------------------------
// 3. SCORE ANSWER
// -----------------------------------------------------------------------------
const scoreAnswer = async ({ question, answer, conversationHistory, config, interviewInsights }) => {
  const systemMessage = `${buildSystemPrompt(config)}\nCandidate Skills: ${(interviewInsights?.skills || []).join(', ')}\nReturn ONLY valid JSON.`;

  const userMessage = `Score this answer based STRICTLY on the Difficulty (${config.difficulty}) and Emphasis (${config.emphasis}).
Question: ${question}
Answer: ${answer}

Return JSON:
{
  "score": 1-10,
  "communicationScore": 1-10,
  "technicalScore": 1-10,
  "behavioralScore": 1-10,
  "problemSolvingScore": 1-10,
  "label": "Excellent|Good|Needs Improvement",
  "feedback": "...",
  "improvements": ["..."],
  "redFlags": ["..."]
}`;

  return await callGroq(systemMessage, userMessage);
};

// -----------------------------------------------------------------------------
// 4. GENERATE NEXT QUESTION
// -----------------------------------------------------------------------------
const generateNextQuestion = async ({ config, previousQuestions, answers, conversationHistory, dialogueState, interviewInsights }) => {
  const systemMessage = `${buildSystemPrompt(config)}\nReturn ONLY valid JSON.`;

  const numAnswers = answers.length;
  const codingCount = answers.filter(a => a.type === 'coding').length;
  const isNearEnd = numAnswers >= Math.floor(config.durationTarget / 4); 

  const userMessage = `Determine the next best question to ask. Do NOT repeat previous questions.
Previously asked:
${previousQuestions.map((q, i) => `${i+1}. ${q}`).join("\n")}

Current State:
- Questions asked so far: ${numAnswers}
- Is near end of target duration: ${isNearEnd}
- Coding questions asked so far: ${codingCount}
- Current Stage: ${dialogueState?.currentStage || 'initial'}

If generating a CODING question (shouldOpenCodeEditor=true):
1. The language MUST be "python".
2. You MUST provide at least 2 "sampleTestCases" (visible to candidate).
3. You MUST provide at least 2 "hiddenTestCases" (hidden from candidate).
4. The input/expectedOutput fields in test cases MUST be valid Python literals that can be evaluated via \`eval()\`. (e.g. "[1, 2, 3]", "5")
5. The boilerplate MUST be directly runnable in the editor.

Return JSON:
{
  "title": "...",
  "question": "...",
  "questionType": "behavioral|resume|technical|coding|system_design|closing",
  "interviewStage": "...",
  "shouldOpenCodeEditor": true|false,
  "codingLanguage": "python",
  "functionSignature": "def solve(nums):",
  "boilerplate": "...",
  "problemStatement": "...",
  "constraints": ["..."],
  "expectedConcepts": ["..."],
  "difficultyLabel": "Easy|Medium|Hard",
  "sampleTestCases": [{"id": "sample-1", "input": "...", "expectedOutput": "...", "explanation": "..."}],
  "hiddenTestCases": [{"id": "hidden-1", "input": "...", "expectedOutput": "..."}],
  "evaluationNotes": ["..."],
  "shouldConclude": true|false,
  "reasoningFocus": "...",
  "evaluationFocus": ["..."]
}`;

  return await callGroq(systemMessage, userMessage);
};

// -----------------------------------------------------------------------------
// 5. REVIEW CODE
// -----------------------------------------------------------------------------
const reviewCode = async ({ questionObj, code, language, config, sampleResults, hiddenResults, summary }) => {
  const systemMessage = `${buildSystemPrompt(config)}\nReturn ONLY valid JSON.`;

  const userMessage = `Review this code submission based on the actual execution test results.
Problem: ${questionObj.problemStatement}
Language: ${language}
Code:
\`\`\`${language}
${code}
\`\`\`

Test Execution Summary:
Passed Sample Tests: ${summary.passedSample} / ${summary.totalSample}
Passed Hidden Tests: ${summary.passedHidden} / ${summary.totalHidden}
Overall Pass Rate: ${summary.overallPassRate}

Return JSON:
{
  "passedSampleTests": ${summary.passedSample},
  "totalSampleTests": ${summary.totalSample},
  "passedHiddenTests": ${summary.passedHidden},
  "totalHiddenTests": ${summary.totalHidden},
  "overallPassRate": ${summary.overallPassRate},
  "codeScore": 1-10,
  "codeFeedback": "...",
  "codeReview": {
    "strengths": ["..."],
    "weaknesses": ["..."],
    "edgeCaseIssues": ["..."],
    "optimizationSuggestions": ["..."]
  },
  "spokenSummary": "..."
}

Rules for spokenSummary:
- 2 to 4 sentences max
- conversational, like a real interviewer speaking
- must mention how many tests passed
- must mention one key observation about the code approach
- must mention one improvement or edge case to consider
- must NOT be a bullet list
- must NOT sound like it is reading structured data

Note: Ensure 'codeFeedback' acknowledges the actual pass/fail results. If tests failed, mention what needs fixing. If all passed, praise the solution.`;

  try {
    const result = await callGroq(systemMessage, userMessage);
    if (!result.spokenSummary) {
      result.spokenSummary = `Your solution passed ${summary.passedSample} of ${summary.totalSample} sample tests and ${summary.passedHidden} of ${summary.totalHidden} hidden tests. Score: ${result.codeScore || 0} out of 10.`;
    }
    return result;
  } catch (err) {
    console.error("AI review code error:", err);
    return {
      passedSampleTests: summary.passedSample,
      totalSampleTests: summary.totalSample,
      passedHiddenTests: summary.passedHidden,
      totalHiddenTests: summary.totalHidden,
      overallPassRate: summary.overallPassRate,
      codeScore: 0,
      codeFeedback: "Code evaluation completed. Results are available.",
      codeReview: { strengths: [], weaknesses: [], edgeCaseIssues: [], optimizationSuggestions: [] },
      spokenSummary: `Your solution passed ${summary.passedSample} of ${summary.totalSample} sample tests and ${summary.passedHidden} of ${summary.totalHidden} hidden tests.`
    };
  }
};

// -----------------------------------------------------------------------------
// 6. GENERATE CONCLUSION
// -----------------------------------------------------------------------------
const generateInterviewConclusion = async (config, answers, conversationHistory) => {
  const systemMessage = `${buildSystemPrompt(config)}\nReturn ONLY valid JSON.`;

  const userMessage = `The interview is over. Generate a final conclusion summary based on the candidate's performance.
History:
${formatHistory(conversationHistory)}

Return JSON:
{
  "finalConclusion": "...",
  "interviewSummary": "...",
  "overallFocusAreas": ["...", "..."],
  "shouldAskCandidateQuestions": true
}`;

  return await callGroq(systemMessage, userMessage);
};

// -----------------------------------------------------------------------------
// 7. GENERATE OVERALL SUMMARY
// -----------------------------------------------------------------------------
const generateOverallSummary = async (sessionsData) => {
  const systemMessage = `You are an expert career coach AI.
You will be provided with a summary of a candidate's past interview sessions.
Analyze their trends and provide a comprehensive career coaching summary.
Return ONLY valid JSON.`;

  const userMessage = `Here is the candidate's history:
${JSON.stringify(sessionsData, null, 2)}

Return JSON:
{
  "overallSummary": "...",
  "strengths": ["..."],
  "recurringWeaknesses": ["..."],
  "communicationTrends": "...",
  "technicalTrends": "...",
  "behavioralTrends": "...",
  "codingTrends": "...",
  "recommendedFocusAreas": ["..."],
  "improvementPlan": ["..."],
  "confidenceTrend": "...",
  "bestMode": "...",
  "mostImprovedArea": "..."
}`;

  return await callGroq(systemMessage, userMessage);
};

module.exports = {
  analyzeResume,
  analyzeGap,
  classifyInterviewTurn,
  scoreAnswer,
  generateNextQuestion,
  reviewCode,
  generateInterviewConclusion,
  generateOverallSummary
};
