const dimensions = ['Technical', 'Communication', 'Behavioral', 'ProblemSolving'];
const valid = n => Number.isFinite(n) && n >= 0 && n <= 10;

function validateReview(review) {
  if (!valid(review?.score) || typeof review.feedback !== 'string' || !review.feedback.trim()) {
    throw new Error('Incomplete assessment');
  }
  for (const name of dimensions) {
    const key = name[0].toLowerCase() + name.slice(1) + 'Score';
    if (review[key] != null && !valid(review[key])) throw new Error('Invalid ' + key);
  }
  for (const key of ['improvements', 'redFlags']) {
    review[key] = Array.isArray(review[key]) ? review[key].filter(x => typeof x === 'string') : [];
  }
  review.label = review.score >= 8 ? 'Excellent' : review.score >= 5 ? 'Good' : 'Needs Improvement';
  return review;
}

function summarize(session) {
  const answers = session.answers.filter(a => valid(a.score) && ['voice','coding'].includes(a.answerType));
  function mean(key) {
    const scores = answers.map(a => a[key]).filter(valid);
    return scores.length ? Number((scores.reduce((x,y) => x+y, 0) / scores.length).toFixed(1)) : undefined;
  }
  session.overallAverageScore = mean('score');
  for (const name of dimensions) {
    session['overall' + name + 'Score'] = mean(name[0].toLowerCase() + name.slice(1) + 'Score');
  }
  return { totalAnswered: answers.length, overallAverageScore: session.overallAverageScore };
}

module.exports = { summarize, validateReview };
