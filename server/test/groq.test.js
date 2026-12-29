const test = require('node:test');
const assert = require('node:assert/strict');
const {withGroq,current,listModels,checkModel} = require('../services/groqSession');

function invoke(mode,key,model,task) {
  const req = {get:name=>name==='x-groq-key'?key:model};
  const res = {set(){},status(code){this.code=code;return this},json(data){this.body=data}};
  return new Promise((resolve,reject)=>{
    withGroq(mode)(req,res,()=>Promise.resolve(task(current(),res)).then(()=>resolve(res),reject));
    if(res.code) resolve(res);
  });
}
test('missing credentials and incompatible models are rejected',async()=>{
  for(const [mode,key,id] of [['chat',null,'a'],['audio','mock-key','text'],['chat','mock-key','whisper-v3']]){
    assert.equal((await invoke(mode,key,id)).code,400);
  }
});
test('concurrent users have isolated keys and model IDs',async()=>{
  await Promise.all(['alice','bob'].map(id=>invoke('chat','mock-key-'+id,id,async()=>{
    await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(current().model,id);
    assert.equal(current().groq.apiKey,'mock-key-'+id);
  })));
  assert.throws(current);
});
test('model discovery only returns active unique IDs',async()=>{
  const res=await invoke('list','mock-key',null,({groq},res)=>{
    groq.models.list=async()=>({data:[{id:'z'},{id:'z'},{id:'a'},{id:'b',active:false}]});
    return listModels({},res);
  });
  assert.deepEqual(res.body.models,['a','z']);
});
test('provider errors do not echo keys',async()=>{
  const res=await invoke('list','mock-key',null,({groq},res)=>{
    groq.models.list=async()=>{throw Object.assign(new Error('mock-key'),{status:401})};
    return listModels({},res);
  });
  assert.equal(res.code,401);
  assert.ok(!JSON.stringify(res.body).includes('mock-key'));
});
test('selected model must return valid structured output',async()=>{
  const res=await invoke('chat','mock-key','my-model',({groq},res)=>{
    groq.chat.completions.create=async input=>{
      assert.equal(input.model,'my-model');
      return {choices:[{message:{content:'{"ready":true}'}}]};
    };
    return checkModel({},res);
  });
  assert.equal(res.body.ready,true);
});
