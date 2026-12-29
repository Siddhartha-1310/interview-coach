const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize, validateReview } = require('../utils/scoring');
process.env.GROQ_API_KEY = 'test';
const Session = require('../models/Session');
const User = require('../models/User');
const ai = require('../services/ai.service');
const api = require('../controllers/interview.controller');

test('zero counts, missing evidence and commands do not', () => {
  const session = { answers: [
    {answerType:'voice', score:0, communicationScore:0},
    {answerType:'coding', score:9, technicalScore:8},
    {answerType:'skip', score:10}
  ] };
  assert.deepEqual(summarize(session), { totalAnswered:2, overallAverageScore:4.5 });
  assert.equal(session.overallCommunicationScore, 0);
  assert.equal(session.overallTechnicalScore, 8);
  assert.equal(session.overallBehavioralScore, undefined);
  assert.equal(summarize({answers:[]}).overallAverageScore, undefined);
});
test('malformed AI reviews are rejected before storage', () => {
  for (const score of [null, '7', NaN, -1, 11]) assert.throws(() => validateReview({score, feedback:'ok'}));
  assert.throws(() => validateReview({score:5, feedback:'ok', technicalScore:11}));
  assert.equal(validateReview({score:8, feedback:'ok'}).label,'Excellent');
});

let session;
test.beforeEach(() => {
  session = new Session({jobRole:'Engineer', userId:'123456789012345678901234',
    resumeId:'123456789012345678901234', currentQuestionText:'Why?', questions:['Why?'],
    dialogueState:{currentStage:'initial'}});
  session.save = async () => session.validate();
  Session.findOne = async () => session;
  User.findById = () => ({select: () => ({lean: async () => null})});
  ai.classifyInterviewTurn = async () => ({intent:'final_answer', extractedAnswer:'wrong'});
  ai.generateNextQuestion = async () => ({question:'Next?'});
  ai.scoreAnswer = async () => ({score:8, feedback:'Good example'});
});
async function request(action, body = {}) {
  const res = {status(n){this.code=n;return this}, json(data){this.data=data}};
  await api[action]({user:{userId:session.userId},body:{sessionId:session.id,transcript:'I stop coding', ...body}},res);
  return res;
}
test('two identical replies keep distinct feedback links and original text', async () => {
  for (let i=0;i<2;i++) {
    assert.equal((await request('processTurn')).code,200);
    assert.equal(session.answers[i].answer,'I stop coding');
    assert.equal(session.answers[i].historyIndex,3*i);
  }
  assert.equal((await request('processTurn',{questionIndex:0})).code,409);
});
test('partial answer and follow-up are evaluated together', async () => {
  ai.classifyInterviewTurn = async () => ({intent:'partial_answer', shouldGenerateFollowUp:true, assistantReply:'Why?'});
  await request('processTurn',{transcript:'First'});
  ai.classifyInterviewTurn = async () => ({intent:'final_answer'});
  await request('processTurn',{transcript:'Second'});
  assert.equal(session.answers[0].answer,'First Second');
  assert.equal(session.dialogueState.partialAnswer,'');
});
test('repeat never scores even with inconsistent AI flags', async () => {
  ai.classifyInterviewTurn = async () => ({intent:'repeat_request',shouldScore:true});
  assert.match((await request('processTurn')).data.reply,/Why/);
  assert.equal(session.currentQuestionIndex,0);
  assert.equal(session.answers[0].score,undefined);
});
test('ending twice preserves early exit and blocks late answers', async () => {
  ai.classifyInterviewTurn = async () => ({intent:'end_request'});
  await request('processTurn');
  await request('finishSession');
  assert.equal(session.status,'ended_early');
  assert.equal((await request('processTurn')).code,409);
});
test('static review uses server question, never fabricates tests, clears editor', async () => {
  ai.generateNextQuestion = async () => ({question:'Sort',questionType:'coding',hiddenTestCases:[{}]});
  const q = (await request('processTurn')).data.nextQuestion;
  assert.equal(q.hiddenTestCases,undefined);
  assert.deepEqual(q.sampleTestCases,[]);
  assert.equal((await request('runCode')).code,503);
  ai.generateNextQuestion = async () => ({question:'Next?'});
  await request('submitCode',{code:'return sorted(items)',language:'python',question:'Other'});
  assert.equal(session.answers[1].question,'Sort');
  assert.equal(session.dialogueState.activeCodingQuestion,null);
});
