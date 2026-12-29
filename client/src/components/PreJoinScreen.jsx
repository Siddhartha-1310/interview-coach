import { useState, useEffect, useRef } from 'react';
import api from '../services/api';
import { getAudioStream, getRecorderConfig, normalizeTranscript } from '../utils/audioRecording';

const TEST_PARAGRAPH =
  'Artificial intelligence systems increasingly emphasize interpretability, resilience, and computational efficiency. Please evaluate whether my pronunciation, synchronization, and technical articulation remain consistently understandable throughout this simulation.';

const PreJoinScreen = ({
  audioEnabled,
  monitoringEnabled,
  jobRole,
  onJoin,
  selectedVoice,
  speakAloud,
}) => {
  const [camStatus, setCamStatus] = useState('checking');
  const [micStatus, setMicStatus] = useState('checking');
  const [micLevel, setMicLevel] = useState(0);
  const [isRecordingTest, setIsRecordingTest] = useState(false);
  const [testTranscript, setTestTranscript] = useState('');
  const [testSimilarity, setTestSimilarity] = useState('');

  const videoRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const streamRef = useRef(null);
  const animationFrameRef = useRef(null);
  const testStopTimeoutRef = useRef(null);

  useEffect(() => {
    let mounted = true;

    const initDevices = async () => {
      try {
        if (!audioEnabled && !monitoringEnabled) return;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: monitoringEnabled,
          audio: audioEnabled && { echoCancellation: true }
        });

        if (!mounted) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        setMicStatus('ok');

        if (monitoringEnabled) {
          setCamStatus('ok');
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
          }
        } else {
          setCamStatus('skipped');
        }

        const AudioContextClass =
          window.AudioContext || window.webkitAudioContext;

        if (audioEnabled && AudioContextClass) {
          audioContextRef.current = new AudioContextClass();
          analyserRef.current = audioContextRef.current.createAnalyser();
          const source =
            audioContextRef.current.createMediaStreamSource(stream);
          source.connect(analyserRef.current);
          analyserRef.current.fftSize = 256;

          const bufferLength = analyserRef.current.frequencyBinCount;
          const dataArray = new Uint8Array(bufferLength);

          const updateMicLevel = () => {
            if (!analyserRef.current) return;
            analyserRef.current.getByteFrequencyData(dataArray);

            let sum = 0;
            for (let i = 0; i < bufferLength; i += 1) {
              sum += dataArray[i];
            }

            const average = sum / bufferLength;
            setMicLevel(Math.min(100, Math.round((average / 128) * 100)));
            animationFrameRef.current = requestAnimationFrame(updateMicLevel);
          };

          updateMicLevel();
        }
      } catch (err) {
        console.error('Device error:', err);
        if (mounted) {
          setMicStatus('error');
          setCamStatus(monitoringEnabled ? 'error' : 'skipped');
        }
      }
    };

    initDevices();

    return () => {
      mounted = false;

      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }

      if (testStopTimeoutRef.current) {
        clearTimeout(testStopTimeoutRef.current);
      }

      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }

      if (
        audioContextRef.current &&
        audioContextRef.current.state !== 'closed'
      ) {
        audioContextRef.current.close();
      }
    };
  }, [monitoringEnabled, audioEnabled]);

  const handleTestSpeaker = () => {
    speakAloud(
      'Hi there! I am Alex. If you can hear me clearly, your speakers are working perfectly.',
      null
    );
  };

  const calculateSimilarity = (sourceText, resultText) => {
    const cleanSource = sourceText
      .toLowerCase()
      .replace(/[.,]/g, '')
      .split(/\s+/)
      .filter(Boolean);

    const cleanResult = resultText
      .toLowerCase()
      .replace(/[.,]/g, '')
      .split(/\s+/)
      .filter(Boolean);

    let overlap = 0;
    cleanResult.forEach((word) => {
      if (cleanSource.includes(word)) overlap += 1;
    });

    const ratio = cleanSource.length ? overlap / cleanSource.length : 0;

    if (ratio > 0.8) return 'Excellent';
    if (ratio > 0.5) return 'Good';
    return 'Poor';
  };

  const handleMicTestToggle = async () => {
    if (isRecordingTest) {
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    try {
      const stream = await getAudioStream();
      const { mimeType, extension } = getRecorderConfig();

      const mediaRecorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];
      setTestTranscript('');
      setTestSimilarity('');

      mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setIsRecordingTest(false);

        const blobType = mimeType || 'audio/webm';
        const audioBlob = new Blob(audioChunksRef.current, { type: blobType });

        console.log(`[DEBUG PreJoin] MimeType: ${mimeType}, Ext: ${extension}, BlobSize: ${audioBlob.size}`);

        if (!audioBlob.size) {
          setTestTranscript('No audio captured.');
          return;
        }

        const formData = new FormData();
        formData.append('audio', audioBlob, `test.${extension}`);

        setTestTranscript('Transcribing...');

        try {
          const res = await api.post('/voice/transcribe', formData);
          const { transcriptText } = normalizeTranscript(res.data?.text);
          console.log(`[DEBUG PreJoin] Backend returned: "${transcriptText}"`);

          setTestTranscript(transcriptText || 'No transcript returned.');

          if (transcriptText) {
            setTestSimilarity(calculateSimilarity(TEST_PARAGRAPH, transcriptText));
          }
        } catch (err) {
          console.error('Transcription failed:', err);
          setTestTranscript('Failed to transcribe.');
        }
      };

      mediaRecorder.start();
      setIsRecordingTest(true);

      testStopTimeoutRef.current = setTimeout(() => {
        if (mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 15000);
    } catch (err) {
      console.error('Microphone error:', err);
      alert('Microphone error.');
    }
  };

  const isReady = !monitoringEnabled || camStatus === "ok";

  return (
    <div className="pre-join-screen">
      <div className="pre-join-container">
        <h2>Ready to join?</h2>
        <p style={{ color: '#8b949e', marginBottom: '24px' }}>
          Interviewing for: {jobRole}
        </p>

        <div className="device-preview-row">
          <div className="video-preview-box">
            {monitoringEnabled ? (
              <video ref={videoRef} autoPlay muted playsInline />
            ) : (
              <div className="no-video-avatar">YOU</div>
            )}

            <div className="mic-level-bar">
              <div
                className="mic-level-fill"
                style={{ width: `${micLevel}%` }}
              />
            </div>
          </div>

          <div className="device-status-box">
            <h3>Device Check</h3>
            <ul className="status-list">
              <li>
                <span>Microphone</span>
                <span className={micStatus === 'ok' ? 'status-ok' : 'status-err'}>
                  {!audioEnabled ? 'Typed answers' : micStatus === 'ok'
                    ? 'Connected'
                    : micStatus === 'checking'
                      ? 'Checking...'
                      : 'Not Found'}
                </span>
              </li>

              {monitoringEnabled && (
                <li>
                  <span>Camera</span>
                  <span className={camStatus === 'ok' ? 'status-ok' : 'status-err'}>
                    {camStatus === 'ok'
                      ? 'Connected'
                      : camStatus === 'checking'
                        ? 'Checking...'
                        : 'Not Found'}
                  </span>
                </li>
              )}

              <li>
                <span>Voice (TTS)</span>
                <span className={selectedVoice ? 'status-ok' : 'status-err'}>
                  {selectedVoice ? `Ready: ${selectedVoice.name}` : 'Text captions available'}
                </span>
              </li>
            </ul>

            <div className="test-buttons">
              <button
                className="btn-secondary"
                onClick={handleTestSpeaker}
                disabled={!selectedVoice}
              >
                🔊 Test Speaker
              </button>
            </div>
          </div>
        </div>

        {audioEnabled && <div className="transcription-test-box">
          <h3>Microphone &amp; Transcription Test</h3>
          <p className="test-instructions">
            Please read the following paragraph aloud to test clarity:
          </p>
          <div className="test-paragraph">"{TEST_PARAGRAPH}"</div>

          <button
            className={`btn-secondary ${isRecordingTest ? 'recording-test-btn' : ''}`}
            onClick={handleMicTestToggle}
          >
            {isRecordingTest ? '⏹ Stop & Transcribe' : '🎤 Start Mic Test'}
          </button>

          {testTranscript && (
            <div className="test-result">
              <div className="result-label">Result:</div>
              <div className="result-text">{testTranscript}</div>

              {testSimilarity && (
                <div
                  className={`similarity-badge sim-${testSimilarity.toLowerCase()}`}
                >
                  Quality: {testSimilarity}
                  {testSimilarity === 'Poor' && (
                    <span className="poor-hint">
                      {' '}
                      - Try speaking closer to the mic.
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>}

        <div className="join-footer">
          <button
            className="btn-primary join-btn"
            onClick={onJoin}
            disabled={!isReady}
          >
            Join Interview
          </button>
          {!isReady && (
            <p className="not-ready-hint">
              Camera access is needed for monitored practice.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default PreJoinScreen;