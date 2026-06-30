import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../services/api';
import { useFaceMonitor } from '../hooks/useFaceMonitor';
import CodeEditor from '../components/CodeEditor';
import PreJoinScreen from '../components/PreJoinScreen';
import { getAudioStream, getRecorderConfig, normalizeTranscript } from '../utils/audioRecording';
import './Interview.css';

const Interview = () => {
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
  const [userCaption, setUserCaption] = useState('');
  const [codeQuestion, setCodeQuestion] = useState(null);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [violations, setViolations] = useState(0);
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

  // Tab switch detection
  useEffect(() => {
    if (callState === 'pre_join' || callState === 'completed' || callState === 'terminated') return;

    const handleFocusLoss = () => {
      setTabSwitchCount(prev => {
        const newCount = prev + 1;
        
        api.post('/interview/monitor', { 
          sessionId, 
          type: "tab_switch", 
          note: "Tab switched", 
          count: newCount,
          questionIndex: currentQuestionIndex 
        }).catch(e => console.error(e));
        
        if (newCount >= 6) {
           handleEndInterview("terminated", "Due to multiple tab switches, this interview has been terminated.");
        } else {
           setShowWarningOverlay(true);
           setCallState('ai_speaking');
           speakAloud(`I noticed you switched away. Please stay focused on the interview.`, () => {
             setCallState('candidate_turn');
           });
        }
        return newCount;
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (pendingTabSwitchRef.current) clearTimeout(pendingTabSwitchRef.current);
        pendingTabSwitchRef.current = setTimeout(handleFocusLoss, 500);
      }
    };

    const handleWindowBlur = () => {
      if (pendingTabSwitchRef.current) clearTimeout(pendingTabSwitchRef.current);
      pendingTabSwitchRef.current = setTimeout(handleFocusLoss, 500);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      if (pendingTabSwitchRef.current) clearTimeout(pendingTabSwitchRef.current);
    };
  }, [callState, sessionId, currentQuestionIndex]);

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
    
    return () => handleStopSpeech();
  }, []);

  const handleStopSpeech = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (pendingSpeechTimeoutRef.current) clearTimeout(pendingSpeechTimeoutRef.current);
    isAiSpeakingRef.current = false;
    window._activeUtterance = null;
    setAlexCaption('');
  };

  const speakAloud = useCallback((text, onEnd) => {
    if (!('speechSynthesis' in window) || !selectedVoice || isRecordingRef.current) {
      if (onEnd) onEnd();
      return;
    }
    
    handleStopSpeech();
    
    pendingSpeechTimeoutRef.current = setTimeout(() => {
      if (isRecordingRef.current) return; // double check

      isAiSpeakingRef.current = true;
      const sentences = text.split(/(?<=\. |\? |\! )/).filter(s => s.trim().length > 0);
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
        isAiSpeakingRef.current = false;
        setAlexCaption('');
        window._activeUtterance = null;
        if (onEnd && !isRecordingRef.current) onEnd();
      };

      utterance.onerror = () => {
        isAiSpeakingRef.current = false;
      }

      window._activeUtterance = utterance;
      window.speechSynthesis.speak(utterance);
    }, 150);
  }, [selectedVoice]);

  // Face Monitoring Hook
  const { monitorStatus, streamReady, permissionError, stopMonitoring, pauseMonitoring, resumeMonitoring } = useFaceMonitor({
    videoRef,
    enabled: monitoringEnabled && !sessionEnded && callState !== 'terminated' && callState !== 'pre_join',
    onViolation: async (type, note) => {
      handleStopSpeech();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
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

  useEffect(() => {
    if (callState === 'coding_question_open' || callState === 'code_submitted_reviewing') {
      if (pauseMonitoring) pauseMonitoring();
    } else if (callState !== 'pre_join' && callState !== 'paused' && !sessionEnded) {
      if (resumeMonitoring) resumeMonitoring();
    }
  }, [callState, pauseMonitoring, resumeMonitoring, sessionEnded]);

  const handleJoinInterview = () => {
    setCallState('intro');
  };

  // Initial Intro Sequence
  useEffect(() => {
    if (callState === 'intro' && openingQuestion && interviewInsights && selectedVoice && !isAiSpeakingRef.current) {
      setCallState('ai_speaking');
      const introText = `Hi, I'm Alex. I'll be your interviewer today for the ${jobRole} role. I've reviewed your resume. I see ${interviewInsights.candidateSummary}. Let's start with your introduction.`;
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

    // Force Code Editor keyword check on frontend
    const codeKeywords = ["open editor", "open code editor", "let me code", "i want to code", "show editor", "give me editor"];
    if (codeQuestion && codeKeywords.some(kw => transcriptText.toLowerCase().includes(kw))) {
      handleStopSpeech();
      setCallState('coding_question_open');
      return;
    }

    isSubmittingTurnRef.current = true;
    setCallState('processing');
    setUserCaption(transcriptText);

    try {
      const res = await api.post('/interview/process-turn', {
        sessionId,
        transcript: transcriptText
      });

      const data = res.data;
      
      if (data.sessionEnded) {
        setFinalSummary(data.finalSummary);
        handleEndInterview("completed", data.reply);
        isSubmittingTurnRef.current = false;
        return;
      }

      if (data.action === "open_code_editor" || data.action === "coding") {
        setCodeQuestion({
          question: data.nextQuestion?.question || data.currentQuestion,
          language: data.nextQuestion?.codingLanguage || 'python',
          boilerplate: data.nextQuestion?.boilerplate || ''
        });
        setCallState('coding_question_open');
        isSubmittingTurnRef.current = false;
        return;
      }

      setCallState('ai_speaking');
      speakAloud(data.reply, () => {
        if (data.shouldAdvance && data.nextQuestion) {
          setCurrentQuestion(data.nextQuestion.question);
          setCurrentQuestionIndex(prev => prev + 1);
          
          if (data.nextQuestion.isCodingQuestion) {
            setCodeQuestion({
              question: data.nextQuestion.question,
              language: data.nextQuestion.codingLanguage,
              boilerplate: data.nextQuestion.boilerplate
            });
            // Let them answer by voice OR click the Open Editor button
            setCallState('ai_speaking');
            speakAloud(data.nextQuestion.question, () => {
              setCallState('candidate_turn');
            });
          } else {
            setCodeQuestion(null);
            setCallState('ai_speaking');
            speakAloud(data.nextQuestion.question, () => {
              setCallState('candidate_turn');
            });
          }
        } else {
          setCallState('candidate_turn');
        }
      });

    } catch (err) {
      console.error(err);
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
            setUserCaption('Failed to transcribe audio.');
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
        alert('Microphone access denied or unsupported.');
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
    setSessionEnded(true);
    try {
      if (reason === "terminated") {
        await api.post('/interview/terminate', { sessionId, reason: "Policy Violation" });
        setCallState('terminated');
      } else {
        await api.post('/interview/finish', { sessionId });
        setCallState('ai_speaking');
        speakAloud(finalReply, () => {
          setCallState('completed');
        });
      }
      if (monitoringEnabled && stopMonitoring) stopMonitoring();
    } catch (err) { console.error(err); }
  };

  const handleCodeRun = async (code, language) => {
    try {
      const res = await api.post('/interview/run-code', {
        sessionId,
        code,
        language
      });
      return res.data.runResults;
    } catch (err) {
      throw new Error(err.response?.data?.message || err.message || "Failed to run code");
    }
  };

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
      
      console.log("[handleCodeSubmit] response:", data);
      
      const textToSpeak = data.spokenSummary || data.reply || "Code submitted. Here's your evaluation.";
      
      console.log("[handleCodeSubmit] spokenSummary:", textToSpeak);
      console.log("[speakAloud] called with:", textToSpeak);
      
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
      console.error(err);
      setCallState('candidate_turn');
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
          {!isCodeMode && <div className="tile__caption-bar">{alexCaption || (isAiActive ? 'Speaking...' : 'Listening...')}</div>}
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
          onRun={handleCodeRun}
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
              Your turn to answer. Click the mic to begin.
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
            setCallState('processing');
            handleProcessTurn("Can you repeat the question?");
          }}
          disabled={!['candidate_turn', 'ai_speaking'].includes(callState)}
          title="Repeat Question"
        >
          🔄
        </button>

        <button 
          className={`control-btn ${['candidate_turn', 'ai_speaking', 'intro'].includes(callState) ? 'control-btn--mic-ready' : ''} ${callState === 'recording' ? 'control-btn--mic-recording' : ''}`}
          style={{ width: '64px', height: '64px', fontSize: '24px' }}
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
            handleProcessTurn("I would like to skip this question.");
          }}
          disabled={!['candidate_turn', 'recording', 'ai_speaking'].includes(callState)}
          title="Skip Question"
        >
          ⏭️
        </button>

        <button 
          className="control-btn control-btn--end"
          onClick={() => handleEndInterview()}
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
                <div><strong>Average Score:</strong> {finalSummary.overallAverageScore}/10</div>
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
