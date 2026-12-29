import { useState, useEffect, useRef, useCallback, useEffectEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api, { getConnection } from '../services/api';
import { useFaceMonitor } from '../hooks/useFaceMonitor';
import CodeEditor from '../components/CodeEditor';
import PreJoinScreen from '../components/PreJoinScreen';
import { getAudioStream, getRecorderConfig, normalizeTranscript } from '../utils/audioRecording';
import './Interview.css';

const Interview = () => {
  const audioEnabled = Boolean(getConnection()?.audio);
  const location = useLocation();
  const navigate = useNavigate();
  const sessionData = location.state?.sessionData || {};
  const { sessionId, jobRole = "", monitoringEnabled = false, openingQuestion = "", interviewInsights, settings = {} } = sessionData;

  // Single Call State Machine
  // 'pre_join' | 'intro' | 'ai_speaking' | 'candidate_turn' | 'recording' | 'processing' | 
  // 'coding_question_open' | 'code_submitted_reviewing' | 'paused' | 'completed' | 'terminated'
  const [callState, setCallState] = useState('pre_join');

  // Data State
  const [currentQuestion, setCurrentQuestion] = useState(openingQuestion);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [alexCaption, setAlexCaption] = useState('');
  const [draft, setDraft] = useState("");
  const [userCaption, setUserCaption] = useState('');
  const [codeQuestion, setCodeQuestion] = useState(null);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [, setViolations] = useState(0);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [finalSummary, setFinalSummary] = useState(null);

  // Single TTS Voice ref
  const [selectedVoice, setSelectedVoice] = useState(null);

  // Concurrency & Handoff Guards
  const isAiSpeakingRef = useRef(false);
  const isRecordingRef = useRef(false);
  const isSubmittingTurnRef = useRef(false);
  const isSubmittingCodeRef = useRef(false);
  const pendingSpeechTimeoutRef = useRef(null);

  // Tab switch detection state
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [showWarningOverlay, setShowWarningOverlay] = useState(false);
  const pendingTabSwitchRef = useRef(null);

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const videoRef = useRef(null);
  const autoStopTimeoutRef = useRef(null);
  const repeatDebounceRef = useRef(0);

  // Timer
  useEffect(() => {
    let timer;
    if (callState !== 'pre_join' && callState !== 'completed' && callState !== 'terminated') {
      timer = setInterval(() => setElapsedTime(prev => prev + 1), 1000);
    }
    return () => clearInterval(timer);
  }, [callState]);

  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  // Redirect if missing session
  useEffect(() => {
    if (!location.state?.sessionData) {
      navigate('/dashboard');
    }
  }, [location.state, navigate]);

  const handleStopSpeech = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (pendingSpeechTimeoutRef.current) clearTimeout(pendingSpeechTimeoutRef.current);
    isAiSpeakingRef.current = false;
    window._activeUtterance = null;
    setAlexCaption('');
  };

  // Voice Initialization
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) {
        let preferred = voices.find(v => v.name.includes('Google UK English Male'));
        if (!preferred) preferred = voices.find(v => v.name.includes('Google US English'));
        if (!preferred) preferred = voices.find(v => v.name.includes('Microsoft Ryan'));
        if (!preferred) preferred = voices.find(v => v.lang.startsWith('en'));
        if (!preferred) preferred = voices[0];
        setSelectedVoice(preferred);
      }
    };
    
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    
    return () => { window.speechSynthesis.onvoiceschanged = null; handleStopSpeech(); };
  }, []);

  const speakAloud = useCallback((text, onEnd) => {
    if (!('speechSynthesis' in window) || !selectedVoice || isRecordingRef.current) {
      setAlexCaption(text);
      if (onEnd) onEnd();
      return;
    }
    
    handleStopSpeech();
    
    pendingSpeechTimeoutRef.current = setTimeout(() => {
      if (isRecordingRef.current) return; // double check

      isAiSpeakingRef.current = true;
      const sentences = text.split(/(?<=\. |\? |! )/).filter(s => s.trim().length > 0);
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = selectedVoice;
      utterance.rate = 0.96;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      let currentSentenceIdx = 0;
      utterance.onboundary = (event) => {
        if (event.name === 'sentence' && sentences[currentSentenceIdx]) {
          setAlexCaption(sentences[currentSentenceIdx]);
          currentSentenceIdx++;
        }
      };

      utterance.onstart = () => {
        setAlexCaption(sentences[0] || text);
      };

      utterance.onend = () => {
        if (window._activeUtterance !== utterance) return;
        isAiSpeakingRef.current = false;
        setAlexCaption('');
        window._activeUtterance = null;
        if (onEnd && !isRecordingRef.current) onEnd();
      };

      utterance.onerror = utterance.onend;
      window._activeUtterance = utterance;
      window.speechSynthesis.speak(utterance);
    }, 150);
  }, [selectedVoice]);

  const discardRecording = useCallback(() => {
    clearTimeout(autoStopTimeoutRef.current);
    const recorder = mediaRecorderRef.current;
    if (recorder) {
      recorder.onstop = null;
      if (recorder.state === 'recording') recorder.stop();
      recorder.stream.getTracks().forEach(track => track.stop());
    }
    isRecordingRef.current = false;
  }, []);
  useEffect(() => discardRecording, [discardRecording]);

  // Face Monitoring Hook
  const { streamReady, permissionError, stopMonitoring } = useFaceMonitor({
    videoRef,
    enabled: monitoringEnabled && !sessionEnded && callState !== 'terminated' && callState !== 'pre_join',
    onViolation: async (type, note) => {
      if (!['candidate_turn', 'recording', 'ai_speaking'].includes(callState)) return;
      handleStopSpeech();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        discardRecording();
      }
      
      setCallState('paused');

      try {
        const res = await api.post('/interview/monitor-event', {
          sessionId, type, questionIndex: currentQuestionIndex, note
        });
        setViolations(res.data.violationCount);
        if (res.data.violationCount >= 3) {
          handleEndInterview("terminated");
        }
      } catch (err) { console.error(err); }
    }
  });

  const handleJoinInterview = () => {
    setCallState('intro');
  };

  // Initial Intro Sequence
  useEffect(() => {
    if (callState === 'intro' && openingQuestion && !isAiSpeakingRef.current) {
      setCallState('ai_speaking');
      const introText = `Hi, I’m Alex. ${openingQuestion}`;
      speakAloud(introText, () => {
        if (!isRecordingRef.current) setCallState('candidate_turn');
      });
    }
  }, [callState, openingQuestion, interviewInsights, jobRole, selectedVoice, speakAloud]);

  // Process Turn Function
  const handleProcessTurn = async (rawTranscript) => {
    if (isSubmittingTurnRef.current) return;
    
    const { transcriptText, isValid } = normalizeTranscript(rawTranscript);

    if (!isValid) {
      setCallState('candidate_turn');
      setUserCaption("I couldn't hear that clearly. Please try again.");
      return;
    }

    isSubmittingTurnRef.current = true;
    setCallState('processing');
    setUserCaption(transcriptText);

    try {
      const res = await api.post('/interview/process-turn', {
        sessionId,
        questionIndex: currentQuestionIndex,
        transcript: transcriptText
      });

      const data = res.data;
      
      setDraft('');
      if (data.sessionEnded) {
        setFinalSummary(data.finalSummary);
        handleEndInterview("saved", data.reply);
        return;
      }
      const next = data.nextQuestion;
      if (data.shouldAdvance && next) {
        setCurrentQuestion(next.question);
        setCurrentQuestionIndex(prev => prev + 1);
        setCodeQuestion(next.shouldOpenCodeEditor ? next : null);
      }
      if (next?.shouldOpenCodeEditor) {
        setCodeQuestion(next);
        setCallState('coding_question_open');
        return;
      }
      setCallState('ai_speaking');
      speakAloud([data.reply, next?.question].filter(Boolean).join(' '), () => setCallState('candidate_turn'));
    } catch (err) {
      setDraft(transcriptText);
      setUserCaption(err.response?.data?.message || "Could not save. Review and retry.");
      setCallState('candidate_turn');
    } finally {
      isSubmittingTurnRef.current = false;
    }
  };

  const handleMicToggle = async () => {
    if (['candidate_turn', 'ai_speaking', 'intro'].includes(callState)) {
      // Audio State Lock - Enforce Hand-off
      handleStopSpeech();
      isRecordingRef.current = true;

      try {
        const stream = await getAudioStream();
        if (!isRecordingRef.current) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        const { mimeType, extension } = getRecorderConfig();

        const mediaRecorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
        
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];
        setUserCaption('');

        mediaRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };

        mediaRecorder.onstop = async () => {
          if (autoStopTimeoutRef.current) clearTimeout(autoStopTimeoutRef.current);
          
          if (mediaRecorderRef.current && mediaRecorderRef.current.stream) {
            mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
          }
          isRecordingRef.current = false;

          if (callState === 'paused' || callState === 'terminated') return; 
          
          if (audioChunksRef.current.length === 0) {
            setCallState('candidate_turn');
            return;
          }

          const blobType = mimeType || 'audio/webm';
          const audioBlob = new Blob(audioChunksRef.current, { type: blobType });
          
          console.log(`[DEBUG Interview] MimeType: ${mimeType}, Ext: ${extension}, BlobSize: ${audioBlob.size}`);

          const formData = new FormData();
          formData.append('audio', audioBlob, `recording.${extension}`);
          
          setCallState('processing');
          setUserCaption('Transcribing...');
          try {
            const resTrans = await api.post('/voice/transcribe', formData, {
              headers: { 'Content-Type': 'multipart/form-data' }
            });
            handleProcessTurn(resTrans.data.text);
          } catch (err) {
            console.error(err);
            setCallState('candidate_turn');
            setUserCaption(err.response?.data?.message || 'Transcription failed. You can type your answer.');
          }
        };

        mediaRecorder.start();
        setCallState('recording');
        
        autoStopTimeoutRef.current = setTimeout(() => {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            mediaRecorderRef.current.stop();
          }
        }, 90000);

      } catch (err) {
        console.error(err);
        setUserCaption('Microphone unavailable. Type your answer below.');
        setCallState('candidate_turn');
        isRecordingRef.current = false;
      }
    } else if (callState === 'recording') {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
    }
  };

  const handleEndInterview = async (reason = "completed", finalReply = "Thank you. The interview is concluded.") => {
    handleStopSpeech();
    discardRecording();
    setSessionEnded(true);
    try {
      if (reason === "terminated") {
        await api.post('/interview/terminate', { sessionId, reason: "Policy Violation" });
        setCallState('terminated');
      } else {
        if (reason !== 'saved') {
          const { data } = await api.post('/interview/finish', { sessionId });
          setFinalSummary(data.finalSummary);
        }
        setCallState('ai_speaking');
        speakAloud(finalReply, () => {
          setCallState('completed');
        });
      }
      if (monitoringEnabled && stopMonitoring) stopMonitoring();
    } catch {
      setSessionEnded(false);
      setCallState('candidate_turn');
      setUserCaption('Could not end the interview. Please retry.');
    }
  };

  const terminateForTabs = useEffectEvent(() => handleEndInterview('terminated'));
  // Tab switch detection
  useEffect(() => {
    if (!monitoringEnabled || sessionEnded || callState === 'pre_join') return;
    const handleVisibilityChange = () => {
      clearTimeout(pendingTabSwitchRef.current);
      if (!document.hidden) return;
      pendingTabSwitchRef.current = setTimeout(() => {
        if (!document.hidden) return;
        api.post('/interview/monitor-event', { sessionId, type: 'tab_switch', questionIndex: currentQuestionIndex })
          .then(({ data }) => {
            setTabSwitchCount(data.tabSwitchWarnings);
            if (data.tabSwitchWarnings >= 6) terminateForTabs();
            else setShowWarningOverlay(true);
          }).catch(console.error);
      }, 500);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearTimeout(pendingTabSwitchRef.current);
    };
  }, [monitoringEnabled, sessionEnded, callState, sessionId, currentQuestionIndex]);

  const handleCodeSubmit = async (code, language) => {
    if (isSubmittingCodeRef.current) return;
    isSubmittingCodeRef.current = true;
    setCallState('code_submitted_reviewing');
    
    try {
      const res = await api.post('/interview/submit-code', {
        sessionId,
        questionIndex: currentQuestionIndex,
        question: codeQuestion?.question || currentQuestion,
        code,
        language
      });
      
      const data = res.data;
      
      const textToSpeak = data.reply;
      // We keep the editor open while Alex speaks the feedback
      speakAloud(textToSpeak, () => {
        setCodeQuestion(null);
        if (data.nextQuestion) {
          setCurrentQuestion(data.nextQuestion.question);
          setCurrentQuestionIndex(prev => prev + 1);
          
          // Now speak the next question!
          setCallState('ai_speaking');
          speakAloud(data.nextQuestion.question, () => {
            if (data.nextQuestion.isCodingQuestion || data.nextQuestion.shouldOpenCodeEditor) {
              setCodeQuestion(data.nextQuestion);
              setCallState('coding_question_open');
            } else {
              setCallState('candidate_turn');
            }
          });
        } else if (data.sessionEnded || data.nextAction === "end") {
           // Conclude if end
           setCallState('completed');
        } else {
          setCallState('candidate_turn');
        }
      });
      
      return data;
    } catch (err) {
      setCallState('coding_question_open');
      throw new Error(err.response?.data?.message || 'Review failed. Please retry.', { cause: err });
    } finally {
      isSubmittingCodeRef.current = false;
    }
  };


  if (!location.state?.sessionData) return null;

  if (callState === 'pre_join') {
    return (
      <PreJoinScreen 
        monitoringEnabled={monitoringEnabled}
        jobRole={jobRole}
        audioEnabled={audioEnabled}
        onJoin={handleJoinInterview}
        selectedVoice={selectedVoice}
        speakAloud={speakAloud}
      />
    );
  }

  if (monitoringEnabled && permissionError) {
    return (
      <div className="interview-page" style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ background: '#161b22', padding: '40px', borderRadius: '16px', textAlign: 'center', border: '1px solid #ef4444' }}>
          <h2 style={{ color: '#ef4444', marginBottom: '15px' }}>Camera Permission Required</h2>
          <p style={{ color: '#8b949e', marginBottom: '20px' }}>You selected camera monitoring but access was denied.</p>
          <button onClick={() => navigate('/dashboard')} className="control-btn control-btn--mic-ready" style={{borderRadius: '8px', width: 'auto', padding: '0 24px'}}>Return to Dashboard</button>
        </div>
      </div>
    );
  }

  const isCodeMode = callState === 'coding_question_open' || callState === 'code_submitted_reviewing';
  const isAiActive = callState === 'intro' || callState === 'ai_speaking';
  const isUserActive = callState === 'candidate_turn' || callState === 'recording';

  return (
    <div className="interview-page">
      <div style={{ padding: '16px 24px', display: 'flex', justifyContent: 'space-between', color: '#8b949e', borderBottom: '1px solid #21262d' }}>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <span>AI Interviewer · {jobRole}</span>
          {settings.interviewMode && <span style={{ background: 'rgba(59,130,246,0.2)', color: '#60a5fa', padding: '2px 8px', borderRadius: '4px', fontSize: '12px' }}>{settings.interviewMode}</span>}
          {settings.difficulty && <span style={{ background: 'rgba(16,185,129,0.2)', color: '#10b981', padding: '2px 8px', borderRadius: '4px', fontSize: '12px' }}>{settings.difficulty}</span>}
          {settings.emphasis && <span style={{ background: 'rgba(245,158,11,0.2)', color: '#f59e0b', padding: '2px 8px', borderRadius: '4px', fontSize: '12px' }}>{settings.emphasis} Focus</span>}
        </div>
        <div style={{ display: 'flex', gap: '16px' }}>
          {monitoringEnabled && <span style={{ color: '#10b981' }}>📸 Monitored</span>}
          <span>{formatTime(elapsedTime)}</span>
        </div>
      </div>

      <div className={`call-grid ${isCodeMode ? 'pip-mode' : ''}`}>
        <div className={`tile ${isAiActive ? 'tile--active-ai' : ''} ${isCodeMode ? 'pip-tile' : ''}`}>
          <div className="tile__name">Alex — Senior Interviewer</div>
          <div style={{ width: '80px', height: '80px', background: '#21262d', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px', color: '#e6edf3', marginBottom: isCodeMode ? '0' : '32px', transform: isCodeMode ? 'scale(0.5)' : 'none' }}>
            AI
          </div>
          
          {!isCodeMode && (
            <div className="sound-wave">
              <div className="bar"></div>
              <div className="bar"></div>
              <div className="bar"></div>
              <div className="bar"></div>
            </div>
          )}
          {!isCodeMode && <div className="tile__caption-bar">{alexCaption || currentQuestion}</div>}
        </div>

        <div className={`tile ${isUserActive ? 'tile--active-user' : ''} ${isCodeMode ? 'pip-tile' : ''}`}>
          <div className="tile__name">You</div>
          
          {monitoringEnabled ? (
            <>
              <video ref={videoRef} style={{ width: '100%', height: '100%', objectFit: 'cover' }} muted playsInline></video>
              {!streamReady && <div style={{ position: 'absolute', color: '#8b949e' }}>Loading camera...</div>}
            </>
          ) : (
            <div style={{ width: '80px', height: '80px', background: '#2dd4bf', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px', color: '#0d1117', marginBottom: isCodeMode ? '0' : '32px', transform: isCodeMode ? 'scale(0.5)' : 'none' }}>
              YOU
            </div>
          )}

          {callState === 'recording' && !isCodeMode && (
            <div style={{ position: 'absolute', top: '16px', right: '16px' }} className="recording-dot"></div>
          )}

          {!isCodeMode && <div className="tile__caption-bar">{userCaption || (isUserActive ? 'Your turn...' : 'Listening...')}</div>}
        </div>
      </div>

      {showWarningOverlay && (
        <div className="tab-warning-overlay" style={{
          position: 'fixed', top: 0, left: 0, width: '100%', height: '100%',
          backgroundColor: 'rgba(0,0,0,0.8)', zIndex: 9999, display: 'flex',
          justifyContent: 'center', alignItems: 'center', flexDirection: 'column'
        }}>
          <div style={{ background: '#1e1e2f', padding: '40px', borderRadius: '12px', textAlign: 'center', border: '2px solid #ef4444', maxWidth: '400px' }}>
            <h2 style={{ color: '#ef4444', marginBottom: '16px' }}>⚠️ Warning {tabSwitchCount} of 5</h2>
            <p style={{ color: 'white', marginBottom: '24px' }}>You switched tabs during the interview. This is being recorded.</p>
            <button 
              onClick={() => setShowWarningOverlay(false)}
              style={{ background: '#3b82f6', color: 'white', padding: '10px 20px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px' }}
            >
              I understand, continue
            </button>
          </div>
        </div>
      )}

      {isCodeMode && (
        <CodeEditor 
          questionObj={codeQuestion || { question: currentQuestion, codingLanguage: 'python' }}
          key={currentQuestionIndex}
          onSubmit={handleCodeSubmit}
          onClose={() => setCallState('candidate_turn')}
        />
      )}

      {!isCodeMode && (
        <div className="caption-bar">
          {callState === 'intro' && "Starting interview..."}
          {callState === 'ai_speaking' && "Alex is speaking..."}
          {callState === 'candidate_turn' && (
            <div>
              <form onSubmit={e => { e.preventDefault(); handleProcessTurn(draft); }}>
                <input aria-label="Typed answer" placeholder={audioEnabled ? "Type your answer or use the mic" : "Type your answer"}
                  style={{width:'min(65vw, 440px)', padding:10, borderRadius:8}}
                  value={draft} onChange={e => setDraft(e.target.value)} />
                <button type="submit" disabled={!draft.trim()} style={{padding:10}}>Send</button>
              </form>
              {codeQuestion && <div style={{marginTop: '8px', color: '#2dd4bf'}}>Hint: You can answer by voice or open the code editor.</div>}
            </div>
          )}
          {callState === 'recording' && "Recording your answer..."}
          {callState === 'processing' && "Analyzing your response..."}
          {callState === 'paused' && "Interview paused."}
        </div>
      )}

      <div className="control-bar" style={{ zIndex: 10 }}>
        {(callState === 'candidate_turn' || callState === 'ai_speaking') && (
          <button 
            className="control-btn" 
            style={{ width: 'auto', padding: '0 16px', borderRadius: '8px', fontSize: '14px', background: '#2dd4bf', color: '#0d1117', fontWeight: 'bold' }}
            onClick={() => {
              handleStopSpeech();
              setCallState('coding_question_open');
            }}
          >
            💻 Open Code Editor
          </button>
        )}

        <button 
          className="control-btn"
          onClick={() => {
            const now = Date.now();
            if (now - repeatDebounceRef.current < 1000) return;
            repeatDebounceRef.current = now;
            speakAloud(currentQuestion, () => setCallState('candidate_turn'));
          }}
          disabled={!['candidate_turn', 'ai_speaking'].includes(callState)}
          title="Repeat Question"
        >
          🔄
        </button>

        <button 
          className={`control-btn ${['candidate_turn', 'ai_speaking', 'intro'].includes(callState) ? 'control-btn--mic-ready' : ''} ${callState === 'recording' ? 'control-btn--mic-recording' : ''}`}
          style={{ width: '64px', height: '64px', fontSize: '24px' }}
          hidden={!audioEnabled}
          onClick={handleMicToggle}
          disabled={!['candidate_turn', 'recording', 'ai_speaking', 'intro'].includes(callState)}
          title={callState === 'recording' ? "Stop Recording" : "Start Recording"}
        >
          {callState === 'recording' ? '⏹' : '🎤'}
        </button>

        <button 
          className="control-btn"
          onClick={() => {
            setCallState('processing');
            handleStopSpeech();
            handleProcessTurn("I would like to skip this question.");
          }}
          disabled={!['candidate_turn', 'ai_speaking'].includes(callState)}
          title="Skip Question"
        >
          ⏭️
        </button>

        <button 
          className="control-btn control-btn--end"
          onClick={() => handleEndInterview()}
          disabled={sessionEnded || callState === 'processing' || callState === 'code_submitted_reviewing'}
          title="End Interview"
        >
          ✖
        </button>
      </div>

      {callState === 'paused' && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#161b22', padding: '32px', borderRadius: '12px', border: '1px solid #ef4444', textAlign: 'center', maxWidth: '400px' }}>
            <h2 style={{ color: '#ef4444', marginBottom: '16px' }}>⚠️ Interview Paused</h2>
            <p style={{ color: '#e6edf3', marginBottom: '24px' }}>Camera monitoring detected an issue. Please stay in frame and ensure no one else is visible.</p>
            <button onClick={() => setCallState('candidate_turn')} style={{ padding: '12px 24px', background: '#ef4444', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>Resume Interview</button>
          </div>
        </div>
      )}

      {(callState === 'completed' || callState === 'terminated') && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.9)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#161b22', padding: '40px', borderRadius: '16px', border: `1px solid ${callState === 'terminated' ? '#ef4444' : '#2dd4bf'}`, textAlign: 'center', maxWidth: '400px' }}>
            <h2 style={{ color: callState === 'terminated' ? '#ef4444' : '#2dd4bf', marginBottom: '16px' }}>
              {callState === 'terminated' ? 'Interview Terminated' : 'Interview Concluded'}
            </h2>
            <p style={{ color: '#8b949e', marginBottom: '24px' }}>
              {callState === 'terminated' 
                ? "The interview was ended due to repeated monitoring policy violations." 
                : "Thank you for completing the interview. Your session has been saved."}
            </p>
            {finalSummary && (
              <div style={{ background: '#21262d', padding: '16px', borderRadius: '8px', marginBottom: '24px', color: '#e6edf3' }}>
                <div><strong>Questions Answered:</strong> {finalSummary.totalAnswered}</div>
                <div><strong>Average Score:</strong> {finalSummary.overallAverageScore == null ? 'Unscored' : finalSummary.overallAverageScore + '/10'}</div>
              </div>
            )}
            <button onClick={() => navigate('/dashboard')} style={{ padding: '12px 24px', background: callState === 'terminated' ? '#ef4444' : '#2dd4bf', color: callState === 'terminated' ? 'white' : '#0d1117', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>
              Return to Dashboard
            </button>
          </div>
        </div>
      )}

    </div>
  );
};

export default Interview;
