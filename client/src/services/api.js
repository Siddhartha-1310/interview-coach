import axios from 'axios';

let currentToken = null;

export const setAuthToken = (token) => {
    if (token !== currentToken) disconnect();
    currentToken = token;
};

const getBaseURL = () => {
    // VITE_API_URL should be set to the full base path including /api
    // e.g. https://interview-coach-api-1rip.onrender.com/api
    // For local dev, fall back to '/api' which Vite's proxy will forward correctly.
    return import.meta.env.VITE_API_URL || '/api';
};

const api = axios.create({
    baseURL: getBaseURL(),
    
});

api.interceptors.request.use(
    (config) => {
          if (currentToken) {
                  config.headers.Authorization = `Bearer ${currentToken}`;
          }
          return config;
    },
    (error) => Promise.reject(error)
  );

export default api;

// Ephemeral, per-tab configuration. Never put credentials in URL, history or browser storage.
let connection = null;
const chatPaths = new Set(['/interview/start-session','/interview/process-turn','/interview/submit-code','/interview/summary/all']);
export const getConnection = () => connection?.settings || null;
export const disconnect = () => { connection = null; };
export async function discover(key, signal) {
  const {data} = await api.post('/interview/models', {}, {
    headers:{'X-Groq-Key':key}, signal
  });
  if (!data.models?.length) throw new Error('No active models found.');
  return data.models;
}
export async function connect(key, settings, signal) {
  const secret = key || connection?.key;
  if (!secret) throw new Error('Enter your key again.');
  const {data} = await api.post('/interview/check-model', {}, {
    headers:{'X-Groq-Key':secret,'X-Groq-Model':settings.chat}, signal
  });
  if (!signal.aborted && data.ready === true) connection = {key:secret, settings};
  else throw new Error('Model verification failed.');
}
api.interceptors.request.use(config => {
  const voice = config.url === '/voice/transcribe';
  if (connection && (voice || chatPaths.has(config.url))) {
    config.headers.set('X-Groq-Key',connection.key);
    config.headers.set('X-Groq-Model',voice ? connection.settings.audio : connection.settings.chat);
  }
  if (config.headers.has('X-Groq-Key')) {
    const target = new URL(api.getUri(config), window.location.href);
    if (target.protocol !== 'https:' && !['localhost','127.0.0.1','[::1]'].includes(target.hostname)) {
      throw new Error('Connect over HTTPS to use a Groq key.');
    }
  }
  return config;
});

function scrub(config) {
  config?.headers?.delete?.('X-Groq-Key');
}
api.interceptors.response.use(response => {
  scrub(response.config);
  return response;
}, error => {
  scrub(error.config);
  return Promise.reject(error);
});
