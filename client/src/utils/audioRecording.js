export const getAudioStream = async () => {
  return await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true }
  });
};

export const getRecorderConfig = () => {
  let mimeType = '';
  let extension = 'webm';

  if (typeof MediaRecorder !== 'undefined') {
    if (MediaRecorder.isTypeSupported('audio/webm')) {
      mimeType = 'audio/webm';
      extension = 'webm';
    } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
      mimeType = 'audio/mp4';
      extension = 'mp4';
    }
  }

  return { mimeType, extension };
};

export const normalizeTranscript = (rawTranscript) => {
  const transcriptText = (rawTranscript || '').trim().replace(/\s+/g, ' ');
  const cleaned = transcriptText.toLowerCase().replace(/[^a-z]/g, '');
  const fillerWords = ['uh', 'um', 'ah', 'umm', 'hmm'];
  const isFiller = fillerWords.includes(cleaned);

  return {
    transcriptText,
    isValid: transcriptText.length > 0 && !isFiller,
    cleaned
  };
};
