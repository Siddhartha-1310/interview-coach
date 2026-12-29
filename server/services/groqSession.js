const { AsyncLocalStorage } = require('node:async_hooks');
const { Groq } = require('groq-sdk');

const requests = new AsyncLocalStorage();
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9._:/-]{1,180}$/.test(id);

function providerError(res, error) {
  const status = error?.status;
  if (status === 401) return res.status(401).json({message:'Groq rejected this key. Check it in AI settings.'});
  if (status === 429) return res.status(429).json({message:'Groq usage limit reached. Try again later or switch models.'});
  if ([400,403,404,422].includes(status)) return res.status(400).json({message:'Groq rejected this request. Check model access, input size and JSON support.'});
  return res.status(502).json({message:'Groq could not complete the request. Please retry.'});
}

function withGroq(mode) {
  return (req, res, next) => {
    const apiKey = req.get('x-groq-key');
    const model = req.get('x-groq-model');
    res.set('Cache-Control','no-store');
    if (!apiKey || !/^[!-~]{8,512}$/.test(apiKey)) {
      return res.status(400).json({message:'Connect your Groq API key in AI settings.'});
    }
    if (mode !== 'list' && (!validId(model) || (mode === 'audio') !== /whisper/i.test(model))) {
      return res.status(400).json({message:'Choose a compatible model in AI settings.'});
    }
    const groq = new Groq({ apiKey, timeout: 45000, maxRetries: 1, logLevel: 'off' });
    requests.run({groq, model}, next);
  };
}

function current() {
  const session = requests.getStore();
  if (!session) throw new Error('Missing request-scoped Groq configuration');
  return session;
}

async function listModels(req, res) {
  try {
    const {data} = await current().groq.models.list();
    const ids = data.filter(m => m.active !== false && validId(m.id)).map(m => m.id);
    res.json({models: [...new Set(ids)].sort()});
  } catch (error) { providerError(res, error); }
}

async function checkModel(req, res) {
  try {
    const {groq, model} = current();
    const response = await groq.chat.completions.create({
      model, response_format:{type:'json_object'}, max_completion_tokens:256,
      messages:[{role:'user',content:'Return only this JSON object without explanation: {"ready":true}'}]
    });
    if (JSON.parse(response.choices[0].message.content)?.ready !== true) throw new Error();
    res.json({ready:true});
  } catch (error) { providerError(res, error); }
}

module.exports = { current, withGroq, listModels, checkModel, providerError };
