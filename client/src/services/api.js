import axios from 'axios';

let currentToken = null;

export const setAuthToken = (token) => {
    currentToken = token;
};

const getBaseURL = () => {
    const url = import.meta.env.VITE_API_URL || '/api';
    if (url.startsWith('http') && !url.endsWith('/api')) {
          return `${url}/api`;
    }
    return url;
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
