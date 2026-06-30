import axios from 'axios';

let currentToken = null;

export const setAuthToken = (token) => {
  currentToken = token;
};

const api = axios.create({
  baseURL: '/api',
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
