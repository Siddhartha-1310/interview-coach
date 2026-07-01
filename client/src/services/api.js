import axios from 'axios';

let currentToken = null;

export const setAuthToken = (token) => {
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
