const mongoose = require('mongoose');

const answerSchema = new mongoose.Schema({
  questionIndex: Number,
  question: String,
  answer: String, // processed transcript
  
  // Enhanced tracking
  historyIndex: Number,
  rawTranscript: String,
  normalizedAnswer: String,
  answerType: {
    type: String,
    enum: ["voice", "coding", "skip", "candidate_question", "clarification", "repeat_request"],
    default: "voice"
  },
  questionCategory: String,
  
  // Coding fields
  type: { type: String, enum: ["voice", "coding"], default: "voice" },
  code: { type: String, default: "" },
  language: { type: String, enum: ["python", "cpp", ""], default: "" },
  sampleTestResults: { type: Array, default: [] },
  hiddenTestSummary: { type: Object, default: {} },
  codeReview: {
    passedSampleTests: Number,
    totalSampleTests: Number,
    passedHiddenTests: Number,
    totalHiddenTests: Number,
    overallPassRate: Number,
    passed: Boolean,
    correctness: String,
    codeQuality: String,
    edgeCases: String,
    complexity: String,
    suggestions: [String],
    overallScore: Number
  },

  // Scoring
  score: Number,
  communicationScore: Number,
  technicalScore: Number,
  behavioralScore: Number,
  problemSolvingScore: Number,
  label: String, // Excellent | Good | Needs Improvement
  feedback: String,
  improvements: [String],
  redFlags: [String],
  
  timestamps: {
    questionAskedAt: Date,
    answerStartedAt: Date,
    answerCompletedAt: Date
  }
});

const sessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  resumeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Resume', required: true },
  jobRole: { type: String, required: true },
  
  // Setup fields
  interviewMode: { type: String, default: "Mixed Full Interview" },
  difficulty: { type: String, default: "Medium" },
  emphasis: { type: String, default: "Balanced" },
  durationTarget: { type: Number, default: 20 },
  monitoringEnabled: { type: Boolean, default: false },
  
  // State
  status: { type: String, enum: ['in_progress', 'completed', 'terminated', 'ended_early'], default: 'in_progress' },
  currentQuestionIndex: { type: Number, default: 0 },
  currentQuestionText: { type: String },
  
  // Data
  questions: [String],
  answers: [answerSchema],
  
  // AI Memory / Context
  activeResumeSnapshot: {
    originalName: String,
    extractedText: String
  },
  interviewInsights: {
    candidateSummary: String,
    skills: [String],
    experience: String,
    projects: [String],
    strengths: [String],
    focusAreas: [String],
    suggestedTopics: [String]
  },
  conversationHistory: [{
    role: { type: String, enum: ['system', 'ai', 'user'] },
    type: { type: String },
    message: String,
    timestamp: { type: Date, default: Date.now }
  }],
  dialogueState: {
    partialAnswer: String,
    lastUserIntent: String,
    lastAiAction: String,
    currentStage: String, // e.g. for System Design
    activeCodingQuestion: mongoose.Schema.Types.Mixed
  },

  // Phase 1 Features
  jobDescriptionText: { type: String, default: "" },
  interviewStyle: { type: String, default: "Standard" },
  jdGapAnalysis: {
    matchedSkills: { type: [String], default: [] },
    missingSkills: { type: [String], default: [] },
    probableInterviewFocus: { type: [String], default: [] },
    suggestedPrepAreas: { type: [String], default: [] }
  },
  codingAttempts: [
    {
      questionIndex: Number,
      code: String,
      language: String,
      action: { type: String, enum: ["run", "submit"], default: "run" },
      sampleTestSummary: {
        passed: Number,
        total: Number
      },
      createdAt: { type: Date, default: Date.now }
    }
  ],

  // Metadata & Violations
  violationCount: { type: Number, default: 0 },
  violationEvents: [{
    type: { type: String }, // e.g., "multiple_faces", "no_face"
    questionIndex: Number,
    note: String,
    timestamp: { type: Date, default: Date.now }
  }],
  terminationReason: { type: String },
  terminatedReason: { type: String },
  tabSwitchWarnings: { type: Number, default: 0 },
  tabSwitchTimestamps: [Date],
  extensionsGranted: { type: Number, default: 0 },
  
  // Conclusion / Report fields
  overallAverageScore: { type: Number },
  overallCommunicationScore: { type: Number },
  overallTechnicalScore: { type: Number },
  overallBehavioralScore: { type: Number },
  overallProblemSolvingScore: { type: Number },
  overallLabel: { type: String }, // Excellent | Good | Needs Improvement
  finalConclusion: { type: String },
  interviewSummary: { type: String },
  candidateQuestionsAsked: [{ type: String }]
}, { timestamps: true, optimisticConcurrency: true });

module.exports = mongoose.model('Session', sessionSchema);
