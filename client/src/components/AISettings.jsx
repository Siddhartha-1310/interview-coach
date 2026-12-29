import { useEffect, useRef, useState } from 'react';
import { connect, disconnect, discover } from '../services/api';

const voice = id => /whisper/i.test(id);
const chatCandidate = id => !voice(id) && !/tts|orpheus|safeguard|guard-|prompt-guard|embedding|moderation|compound|playai/i.test(id);

export default function AISettings({active, onChange, onDone}) {
  const [key,setKey] = useState('');
  const [models,setModels] = useState(active?.models || []);
  const [chat,setChat] = useState(active?.chat || '');
  const [audio,setAudio] = useState(active?.audio || '');
  const [busy,setBusy] = useState('');
  const [error,setError] = useState('');
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  function reset() {
    request.current?.abort();
    setModels([]); setChat(''); setAudio(''); setBusy(''); setError('');
  }
  async function run(action, secret = key) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const {signal} = controller;
    setBusy(action); setError('');
    try {
      if (action === 'list') {
        const ids = await discover(secret,signal);
        if (signal.aborted) return;
        setModels(ids);
        setChat(ids.find(id => chatCandidate(id) && /llama.*70b/i.test(id)) || ids.find(chatCandidate) || '');
        setAudio(ids.find(id => voice(id) && /turbo/i.test(id)) || ids.find(voice) || '');
      } else {
        const settings = {chat,audio,models};
        await connect(secret,settings,signal);
        if (!signal.aborted) { onChange(settings); onDone(); }
      }
    } catch (e) {
      if (!signal.aborted) setError(e.response?.data?.message || e.message);
    } finally {
      if (!signal.aborted) setBusy('');
    }
  }
  return <section className="settings">
    <small className="kicker">AI settings</small>
    <h1>Connect Groq</h1>
    <p>Choose the models that run your interviews and transcribe your answers.</p>
    <div className="sheet">
      <div className="line"><h3>Groq API key</h3>
        <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">Get a key ↗</a></div>
      <p>Held in this tab until refresh or logout. Sent through the app server to Groq for AI requests. Your Groq account covers usage.</p>
      <form className="keyrow" onSubmit={e=>{e.preventDefault();run('list');}}>
        <input aria-label="Groq API key" autoComplete="off" type="password" maxLength={512}
          placeholder={active ? 'Paste a replacement key' : 'Paste your Groq key'} value={key}
          onChange={e=>{reset();setKey(e.target.value.trim());}}
          onPaste={e=>{
            const value=e.clipboardData.getData('text').trim();
            e.preventDefault();reset();setKey(value);
            if (/^[!-~]{8,512}$/.test(value)) run('list',value);
          }}/>
        <button className="btn-secondary" disabled={!!busy || !/^[!-~]{8,512}$/.test(key)}>Load models</button>
      </form>
      {active && <div className="line"><span>Connected · {active.chat}</span>
        <button className="text-btn" onClick={()=>{reset();setKey('');disconnect();onChange(null);}}>Disconnect</button></div>}
      <div role="status">{busy==='list' && 'Loading Groq models…'}{error && <p className="problem">{error}</p>}</div>
    </div>
    {models.length>0 && <div className="sheet">
      <h3>Model preferences</h3>
      <label>Interview and feedback
        <select disabled={!!busy} value={chat} onChange={e=>setChat(e.target.value)}>
          <option value="">Choose a chat model</option>
          {models.filter(chatCandidate).map(id=><option key={id}>{id}</option>)}
        </select>
      </label>
      <label>Voice transcription
        <select disabled={!!busy} value={audio} onChange={e=>setAudio(e.target.value)}>
          <option value="">Typed answers only</option>
          {models.filter(voice).map(id=><option key={id}>{id}</option>)}
        </select>
      </label>
      <details><summary>All {models.length} models returned by Groq</summary>
        <ul>{models.map(id=><li key={id}>{id}</li>)}</ul>
      </details>
      <p>Saving sends one short test prompt to check JSON support. Model permissions and limits can vary.</p>
      <button className="btn-primary" onClick={()=>run('check')} disabled={!chat || !!busy}>{busy==='check'?'Checking model…':'Verify and save'}</button>
    </div>}
  </section>;
}
