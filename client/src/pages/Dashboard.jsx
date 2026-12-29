import { useState, useEffect } from 'react';
import { useAuth } from '../context/useAuth';
import { useNavigate } from 'react-router-dom';
import { jwtDecode } from "jwt-decode";
import AISettings from '../components/AISettings';
import api, { getConnection } from '../services/api';
import GapAnalysisCard from '../components/GapAnalysisCard';

const Dashboard = () => {
  const { token, logout } = useAuth();
  const navigate = useNavigate();
  
  const [connection, setConnection] = useState(getConnection);
  const [destination, setDestination] = useState('home');
  function settings(next = 'home') {
    setDestination(next);
    setCurrentView('settings');
  }
  const [currentView, setCurrentView] = useState('home');
  
  let email = '';
  if (token) {
    try { email = jwtDecode(token).email; } catch { email = ''; }
  }

  // Resume states
  const [latestResume, setLatestResume] = useState(null);
  const [file, setFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploadedResumeId, setUploadedResumeId] = useState(null);
  const [showUploadForm, setShowUploadForm] = useState(false);

  // Setup states
  const [jobRole, setJobRole] = useState('');
  const [interviewMode, setInterviewMode] = useState('Mixed Full Interview');
  const [difficulty, setDifficulty] = useState('Medium');
  const [emphasis, setEmphasis] = useState('Balanced');
  const [durationTarget, setDurationTarget] = useState(20);
  const [monitoringEnabled, setMonitoringEnabled] = useState(false);
  const [jobDescriptionText, setJobDescriptionText] = useState('');
  const [interviewStyle, setInterviewStyle] = useState('Standard');
  const [isStartingSession, setIsStartingSession] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [pendingSessionData, setPendingSessionData] = useState(null);

  // History states
  const [sessions, setSessions] = useState([]);
  const [selectedSession, setSelectedSession] = useState(null);
  const [stats, setStats] = useState({ total: 0, avgScore: null, lastDate: null });

  // AI Summary
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [aiSummary, setAiSummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');

  const fetchSessions = async () => {
    try {
      const res = await api.get('/interview/sessions');
      const data = res.data.sessions;
      setSessions(data);
      
      if (data.length > 0) {
        let totalScore = 0;
        let count = 0;
        data.forEach(s => {
          if (Number.isFinite(s.overallAverageScore)) {
            totalScore += s.overallAverageScore;
            count++;
          }
        });
        setStats({
          total: data.length,
          avgScore: count > 0 ? (totalScore / count).toFixed(1) : null,
          lastDate: new Date(data[0].createdAt).toLocaleDateString()
        });
      }
    } catch (err) {
      console.error('Failed to fetch sessions', err);
    }
  };

  const fetchLatestResume = async () => {
    try {
      const res = await api.get('/resume/latest');
      if (res.data.resume) {
        setLatestResume(res.data.resume);
        setUploadedResumeId(res.data.resume.id);
        setShowUploadForm(false);
      } else {
        setShowUploadForm(true);
      }
    } catch (err) {
      console.error(err);
      setShowUploadForm(true);
    }
  };

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        fetchSessions();
        fetchLatestResume();
      }
    });
    return () => { active = false; };
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
      setUploadMessage('');
      setUploadError('');
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file) return setUploadError('Please select a PDF file first.');
    if (file.type !== 'application/pdf') return setUploadError('Only PDF files are allowed.');
    if (file.size > 5 * 1024 * 1024) return setUploadError('File size must be under 5MB.');

    const formData = new FormData();
    formData.append('resume', file);
    setIsUploading(true);
    setUploadError('');
    setUploadMessage('');

    try {
      const res = await api.post('/resume/upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      setUploadMessage(`"${res.data.resume.originalName}" parsed successfully!`);
      setUploadedResumeId(res.data.resume.id);
      setLatestResume(res.data.resume);
      setFile(null);
      if (document.getElementById('resume-upload')) document.getElementById('resume-upload').value = '';
    } catch (err) {
      setUploadError(err.response?.data?.message || 'Upload failed. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleStartInterview = async () => {
    if (!connection) return settings('new');
    if (!uploadedResumeId) return setSetupError('Please select or upload a resume first.');
    if (!jobRole.trim()) return setSetupError('Please enter a target job role.');
    
    setIsStartingSession(true);
    setSetupError('');
    try {
      const res = await api.post('/interview/start-session', { 
        resumeId: uploadedResumeId, 
        jobRole: jobRole.trim(),
        interviewMode,
        difficulty,
        emphasis,
        durationTarget: Number(durationTarget),
        jobDescriptionText,
        interviewStyle,
        monitoringEnabled 
      });
      
      const sessionData = { 
        sessionId: res.data.sessionId, 
        openingQuestion: res.data.openingQuestion,
        interviewInsights: res.data.interviewInsights,
        jdGapAnalysis: res.data.jdGapAnalysis,
        jobRole: jobRole.trim(),
        settings: res.data.settings,
        monitoringEnabled
      };

      if (jobDescriptionText.trim() && res.data.jdGapAnalysis) {
        setPendingSessionData(sessionData);
        setCurrentView('preview');
        setIsStartingSession(false);
      } else {
        navigate('/interview', { state: { sessionData } });
      }
    } catch (err) {
      setSetupError(err.response?.data?.message || 'Failed to start interview.');
      setIsStartingSession(false);
    }
  };

  const handleProceedToInterview = () => {
    if (pendingSessionData) {
      navigate('/interview', { state: { sessionData: pendingSessionData } });
    }
  };

  const handleGenerateSummary = async () => {
    if (!connection) return settings('summary');
    setIsGeneratingSummary(true);
    setSummaryError('');
    try {
      const res = await api.get('/interview/summary/all');
      setAiSummary(res.data.summary);
    } catch (err) {
      setSummaryError(err.response?.data?.message || 'Failed to generate summary.');
    } finally {
      setIsGeneratingSummary(false);
    }
  };

  const getScoreBadgeClass = (score) => {
    if (score == null || score === 'N/A') return '';
    if (score >= 8) return 'badge-green';
    if (score >= 5) return 'badge-yellow';
    return 'badge-red';
  };

  const fetchSessionDetails = async (id) => {
    try {
      const res = await api.get(`/interview/sessions/${id}`);
      setSelectedSession(res.data.session);
      setCurrentView('detail');
    } catch (err) {
      console.error(err);
    }
  };

  const renderHome = () => (
    <section className="studio">
      <small className="kicker">Practice studio</small>
      <h1>Welcome back{email && ', ' + email.split('@')[0]}</h1>
      <div className="hero">
        <div>
          <small className="kicker">{connection ? 'Ready to practice' : 'First step · Connect Groq'}</small>
          <h2>{connection ? 'Practice for your next role' : 'Set up your AI interviewer'}</h2>
          <p>{connection ? 'Pick a role, add your résumé and practice by voice or text.' :
            'Add your Groq key and choose a model. Then start a mock interview tailored to your résumé.'}</p>
          <button className="btn-primary" onClick={()=>connection ? setCurrentView('new') : settings('new')}>
            {connection ? 'New interview' : 'Connect Groq'} →
          </button>
        </div>
        <div className="wave" aria-hidden="true">{[12,28,46,25,66,110,74,43,96,145,93,58,32,65,86,39,24,12].map((h,i)=><i key={i} style={{height:h}}/>)}</div>
      </div>
      <div className="stats-grid">
        {[['Interviews',stats.total],['Average score',stats.avgScore == null ? '—' : stats.avgScore + ' / 10'],['Last practice',stats.lastDate || '—']].map(([name,value])=>(
          <div key={name} className="stat-card"><h3>{name}</h3><strong>{value}</strong></div>
        ))}
      </div>
      <div className="line"><h2>Recent interviews</h2><button className="text-btn" onClick={()=>setCurrentView('history')}>View history →</button></div>
      {sessions.length === 0 && <p>Your interview scores and feedback will appear here after practice.</p>}
      {sessions.slice(0,3).map(row=><button key={row._id} className="recent" onClick={()=>fetchSessionDetails(row._id)}>
        <span>{row.jobRole}<small>{new Date(row.createdAt).toLocaleDateString()} · {row.interviewMode}</small></span>
        <strong>{row.overallAverageScore == null ? row.status.replaceAll('_',' ') : row.overallAverageScore + '/10'} →</strong>
      </button>)}
    </section>
  );

  const renderNewInterview = () => (
    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
      <h2 style={{ fontSize: '1.8rem', marginBottom: '30px' }}>New interview</h2>
      <button className="connection" onClick={()=>settings('new')}>{connection ? 'Groq · ' + connection.chat + ' · Change' : 'Connect Groq to start →'}</button>
      
      <div style={{ background: 'var(--surface-color)', padding: '30px', borderRadius: '16px', border: '1px solid var(--glass-border)', marginBottom: '30px' }}>
        <h3 style={{ fontSize: '1.2rem', marginBottom: '15px' }}>1. Select Resume</h3>
        {latestResume && !showUploadForm ? (
          <div style={{ background: 'rgba(0,0,0,0.2)', padding: '20px', borderRadius: '12px', border: '1px solid #3b82f6', marginBottom: '15px' }}>
            <p style={{ margin: 0, fontWeight: 600 }}>📄 {latestResume.originalName}</p>
            <p style={{ margin: '5px 0 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              Uploaded on {new Date(latestResume.uploadedAt).toLocaleDateString()}
            </p>
            <button onClick={() => setShowUploadForm(true)} className="btn-secondary" style={{ marginTop: '15px', padding: '6px 12px', fontSize: '0.9rem', width: 'auto' }}>
              Replace Resume
            </button>
          </div>
        ) : (
          <form onSubmit={handleUpload}>
            <div className="form-group">
              <input type="file" id="resume-upload" accept=".pdf,application/pdf" onChange={handleFileChange} style={{ background: 'transparent' }} />
            </div>
            {uploadError && <div className="error-msg" style={{textAlign:'left'}}>{uploadError}</div>}
            {uploadMessage && <div style={{color: '#10b981', fontSize: '0.875rem', fontWeight: 500, marginBottom: '10px'}}>{uploadMessage}</div>}
            <div style={{ display: 'flex', gap: '10px' }}>
              <button type="submit" className="btn-secondary" disabled={isUploading} style={{ opacity: isUploading ? 0.7 : 1 }}>
                {isUploading ? 'Parsing PDF...' : 'Upload & Parse'}
              </button>
              {latestResume && (
                <button type="button" className="btn-ghost" onClick={() => setShowUploadForm(false)}>Cancel</button>
              )}
            </div>
          </form>
        )}
      </div>

      {uploadedResumeId && (
        <div style={{ background: 'var(--surface-color)', padding: '30px', borderRadius: '16px', border: '1px solid var(--glass-border)' }}>
          <h3 style={{ fontSize: '1.2rem', marginBottom: '15px' }}>2. Interview Configuration</h3>
          
          <div className="form-group" style={{ marginBottom: '20px' }}>
            <label>Target Job Role</label>
            <input type="text" placeholder="e.g. Senior Frontend Developer" value={jobRole} onChange={(e) => setJobRole(e.target.value)} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '20px' }}>
            <div className="form-group">
              <label>Interview Mode</label>
              <select value={interviewMode} onChange={(e) => setInterviewMode(e.target.value)} style={{ width: '100%', padding: '12px', background: '#0d1117', color: 'white', border: '1px solid #30363d', borderRadius: '8px' }}>
                <option value="Mixed Full Interview">Mixed Full Interview</option>
                <option value="HR / Behavioral">HR / Behavioral</option>
                <option value="Resume Deep Dive">Resume Deep Dive</option>
                <option value="Technical Fundamentals">Technical Fundamentals</option>
                <option value="Coding Round">Coding Round</option>
                <option value="System Design">System Design</option>
              </select>
            </div>
            <div className="form-group">
              <label>Interview Style</label>
              <select value={interviewStyle} onChange={(e) => setInterviewStyle(e.target.value)} style={{ width: '100%', padding: '12px', background: '#0d1117', color: 'white', border: '1px solid #30363d', borderRadius: '8px' }}>
                <option value="Standard">Standard</option>
                <option value="FAANG-style">FAANG-style</option>
                <option value="Startup-style">Startup-style</option>
                <option value="Campus-placement">Campus-placement</option>
                <option value="Recruiter-screen">Recruiter-screen</option>
                <option value="Managerial">Managerial</option>
              </select>
            </div>
            <div className="form-group">
              <label>Difficulty</label>
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} style={{ width: '100%', padding: '12px', background: '#0d1117', color: 'white', border: '1px solid #30363d', borderRadius: '8px' }}>
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '25px' }}>
            <div className="form-group">
              <label>Emphasis</label>
              <select value={emphasis} onChange={(e) => setEmphasis(e.target.value)} style={{ width: '100%', padding: '12px', background: '#0d1117', color: 'white', border: '1px solid #30363d', borderRadius: '8px' }}>
                <option value="Balanced">Balanced</option>
                <option value="Logical Reasoning">Logical Reasoning</option>
                <option value="Communication">Communication</option>
                <option value="Technical Depth">Technical Depth</option>
                <option value="Behavioral Confidence">Behavioral Confidence</option>
              </select>
            </div>
            <div className="form-group">
              <label>Estimated Duration</label>
              <select value={durationTarget} onChange={(e) => setDurationTarget(e.target.value)} style={{ width: '100%', padding: '12px', background: '#0d1117', color: 'white', border: '1px solid #30363d', borderRadius: '8px' }}>
                <option value="10">10 mins (Quick Screen)</option>
                <option value="20">20 mins (Standard)</option>
                <option value="30">30 mins (Deep Dive)</option>
                <option value="45">45 mins (Full Loop)</option>
              </select>
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: '20px' }}>
            <label>Job Description (Optional)</label>
            <textarea 
              placeholder="Paste the Job Description here to get a Gap Analysis before the interview..." 
              value={jobDescriptionText} 
              onChange={(e) => setJobDescriptionText(e.target.value)}
              style={{ width: '100%', padding: '12px', background: '#0d1117', color: 'white', border: '1px solid #30363d', borderRadius: '8px', minHeight: '100px', resize: 'vertical' }}
            />
          </div>

          <div className="form-group" style={{ marginBottom: '25px' }}>
            <label style={{ display: 'block', marginBottom: '10px' }}>Camera Monitoring (Optional)</label>
            <div style={{ display: 'flex', gap: '15px' }}>
              <button 
                type="button" 
                onClick={() => setMonitoringEnabled(true)}
                style={{ 
                  flex: 1, padding: '15px', borderRadius: '8px', border: '2px solid',
                  borderColor: monitoringEnabled ? '#3b82f6' : '#30363d',
                  background: monitoringEnabled ? 'rgba(59, 130, 246, 0.1)' : 'transparent',
                  color: '#e6edf3', cursor: 'pointer'
                }}>
                <span style={{ display: 'block', fontSize: '1.5rem', marginBottom: '5px' }}>📸</span>
                With Camera
              </button>
              <button 
                type="button" 
                onClick={() => setMonitoringEnabled(false)}
                style={{ 
                  flex: 1, padding: '15px', borderRadius: '8px', border: '2px solid',
                  borderColor: !monitoringEnabled ? '#3b82f6' : '#30363d',
                  background: !monitoringEnabled ? 'rgba(59, 130, 246, 0.1)' : 'transparent',
                  color: '#e6edf3', cursor: 'pointer'
                }}>
                <span style={{ display: 'block', fontSize: '1.5rem', marginBottom: '5px' }}>🎤</span>
                Voice Only
              </button>
            </div>
          </div>

          {setupError && <div className="error-msg" style={{textAlign:'left'}}>{setupError}</div>}
          
          <button onClick={handleStartInterview} className="btn-primary" disabled={isStartingSession}>
            {isStartingSession ? 'Analyzing Setup & Starting...' : connection ? 'Start Interview' : 'Connect Groq'}
          </button>
        </div>
      )}
    </div>
  );

  const renderPreview = () => (
    <div style={{ maxWidth: '800px', margin: '0 auto' }}>
      <h2 style={{ fontSize: '1.8rem', marginBottom: '20px' }}>Interview Setup Complete</h2>
      <p style={{ color: 'var(--text-secondary)', marginBottom: '30px' }}>
        We analyzed your resume against the provided Job Description. Review the gaps below before diving in.
      </p>

      {pendingSessionData && pendingSessionData.jdGapAnalysis && (
        <GapAnalysisCard analysis={pendingSessionData.jdGapAnalysis} />
      )}

      <div style={{ display: 'flex', gap: '15px' }}>
        <button onClick={handleProceedToInterview} className="btn-primary">
          Proceed to Live Interview
        </button>
        <button onClick={() => { setPendingSessionData(null); setCurrentView('new'); }} className="btn-ghost">
          Cancel
        </button>
      </div>
    </div>
  );

  const renderHistory = () => (
    <div>
      <h2 style={{ fontSize: '1.8rem', marginBottom: '30px' }}>Interview History</h2>
      {sessions.length === 0 ? (
        <p style={{ color: 'var(--text-secondary)' }}>You haven't completed any interviews yet.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {sessions.map(session => {
            const date = new Date(session.createdAt).toLocaleDateString();
            const avgScore = session.overallAverageScore ?? 'N/A';
            
            return (
              <div key={session._id} className="history-item" onClick={() => fetchSessionDetails(session._id)}>
                <div>
                  <h3 style={{ fontSize: '1.1rem', marginBottom: '5px' }}>{session.jobRole}</h3>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '5px' }}>
                    {date} • Mode: <strong style={{color: '#e6edf3'}}>{session.interviewMode || 'Legacy'}</strong> • Difficulty: <strong style={{color: '#e6edf3'}}>{session.difficulty || 'N/A'}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', marginBottom: '5px' }}>
                    {session.interviewStyle && <span style={{ fontSize: '0.75rem', background: '#30363d', padding: '2px 8px', borderRadius: '10px' }}>Style: {session.interviewStyle}</span>}
                    {session.jobDescriptionText && <span style={{ fontSize: '0.75rem', background: 'rgba(59, 130, 246, 0.2)', color: '#60a5fa', padding: '2px 8px', borderRadius: '10px' }}>JD Analyzed</span>}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#8b949e' }}>
                    Status: <span style={{ color: session.status === 'completed' ? '#10b981' : session.status === 'ended_early' ? '#f59e0b' : '#8b949e' }}>{session.status ? session.status.replace('_', ' ').toUpperCase() : 'UNKNOWN'}</span>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className={`badge ${getScoreBadgeClass(avgScore)}`} style={{ marginBottom: '5px', display: 'inline-block' }}>
                    Score: {avgScore !== 'N/A' ? `${avgScore}/10` : 'N/A'}
                  </div>
                  <div style={{ color: '#3b82f6', fontSize: '0.85rem', marginTop: '5px' }}>View Details →</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderSessionDetail = () => {
    if (!selectedSession) return null;
    return (
      <div style={{ maxWidth: '800px', margin: '0 auto' }}>
        <button onClick={() => setCurrentView('history')} className="btn-secondary" style={{ width: 'auto', marginBottom: '20px', padding: '8px 15px' }}>
          ← Back to History
        </button>
        
        <div style={{ background: 'var(--surface-color)', padding: '30px', borderRadius: '16px', border: '1px solid var(--glass-border)', marginBottom: '30px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <h2 style={{ fontSize: '1.5rem', marginBottom: '5px' }}>{selectedSession.jobRole}</h2>
              <p style={{ color: 'var(--text-secondary)', marginBottom: '10px' }}>
                Mode: <strong style={{color: '#e6edf3'}}>{selectedSession.interviewMode || 'Legacy'}</strong> • Difficulty: <strong style={{color: '#e6edf3'}}>{selectedSession.difficulty || 'N/A'}</strong><br/>
                Emphasis: <strong style={{color: '#e6edf3'}}>{selectedSession.emphasis || 'N/A'}</strong><br/>
                Started on {new Date(selectedSession.createdAt).toLocaleString()} <br/>
                Status: <strong style={{ color: selectedSession.status === 'completed' ? '#10b981' : selectedSession.status === 'terminated' ? '#ef4444' : selectedSession.status === 'ended_early' ? '#f59e0b' : '#8b949e' }}>{selectedSession.status?.toUpperCase()}</strong>
              </p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className={`badge ${getScoreBadgeClass(selectedSession.overallAverageScore)}`} style={{ fontSize: '1.2rem', padding: '10px 20px', marginBottom: '10px', display: 'inline-block' }}>
                {selectedSession.overallAverageScore != null ? `${selectedSession.overallAverageScore}/10` : 'N/A'}
              </div>
              {selectedSession.overallLabel && (
                <div style={{ fontSize: '0.9rem', color: '#60a5fa', marginBottom: '5px' }}>{selectedSession.overallLabel}</div>
              )}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', marginTop: '15px' }}>
             <div style={{background: 'rgba(0,0,0,0.2)', padding: '10px', borderRadius: '8px', textAlign: 'center'}}>
               <div style={{fontSize:'0.8rem', color: '#8b949e'}}>Tech</div>
               <div style={{fontSize:'1.1rem', fontWeight:'bold', color: '#e6edf3'}}>{selectedSession.overallTechnicalScore ?? '-'}</div>
             </div>
             <div style={{background: 'rgba(0,0,0,0.2)', padding: '10px', borderRadius: '8px', textAlign: 'center'}}>
               <div style={{fontSize:'0.8rem', color: '#8b949e'}}>Comms</div>
               <div style={{fontSize:'1.1rem', fontWeight:'bold', color: '#e6edf3'}}>{selectedSession.overallCommunicationScore ?? '-'}</div>
             </div>
             <div style={{background: 'rgba(0,0,0,0.2)', padding: '10px', borderRadius: '8px', textAlign: 'center'}}>
               <div style={{fontSize:'0.8rem', color: '#8b949e'}}>Behav</div>
               <div style={{fontSize:'1.1rem', fontWeight:'bold', color: '#e6edf3'}}>{selectedSession.overallBehavioralScore ?? '-'}</div>
             </div>
             <div style={{background: 'rgba(0,0,0,0.2)', padding: '10px', borderRadius: '8px', textAlign: 'center'}}>
               <div style={{fontSize:'0.8rem', color: '#8b949e'}}>Prob Solv</div>
               <div style={{fontSize:'1.1rem', fontWeight:'bold', color: '#e6edf3'}}>{selectedSession.overallProblemSolvingScore ?? '-'}</div>
             </div>
          </div>

          {selectedSession.interviewInsights && selectedSession.interviewInsights.candidateSummary && (
            <div style={{ marginTop: '25px', padding: '15px', background: 'rgba(59,130,246,0.1)', borderRadius: '8px', border: '1px solid #3b82f6' }}>
              <strong style={{ color: '#60a5fa' }}>Pre-Interview AI Insights:</strong>
              <p style={{ fontSize: '0.9rem', marginTop: '5px', color: '#e6edf3' }}>{selectedSession.interviewInsights.candidateSummary}</p>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '30px', marginTop: '30px' }}>
          <h3 style={{ fontSize: '1.3rem', borderBottom: '1px solid #30363d', paddingBottom: '10px' }}>Full Transcript & Report</h3>
          
          {selectedSession.conversationHistory && selectedSession.conversationHistory.length > 0 ? (
            <div className="transcript-container">
              {selectedSession.conversationHistory.map((turn, idx) => {
                const isAi = turn.role === 'ai';
                const isSystem = turn.role === 'system';
                
                // Match this turn to an answer record if possible
                const matchingAnswer = turn.role === 'user' && selectedSession.answers?.find(a =>
                  a.historyIndex != null ? a.historyIndex === idx :
                    a.rawTranscript === turn.message || a.answer === turn.message || (a.code && turn.type === 'code_submission')
                );

                return (
                  <div key={idx} className={`transcript-bubble-wrapper ${isAi ? 'ai-bubble' : isSystem ? 'sys-bubble' : 'user-bubble'}`}>
                    <div className="bubble-content">
                      <div className="bubble-role">{isAi ? 'Alex (AI)' : isSystem ? 'System' : 'You'}</div>
                      <div className="bubble-text">{turn.message}</div>
                      
                      {/* Show code submission payload */}
                      {matchingAnswer?.type === 'coding' && !isAi && matchingAnswer.code && (
                        <div className="code-snippet-review">
                           <strong>Submitted {matchingAnswer.language} Code:</strong>
                           <pre><code>{matchingAnswer.code}</code></pre>
                        </div>
                      )}

                      {/* Show deep feedback if this was a scored turn */}
                      {matchingAnswer?.score != null && !isAi && (
                        <div className="scored-answer-box">
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                            <strong style={{color: '#60a5fa'}}>Evaluation</strong>
                            <span className={`badge ${getScoreBadgeClass(matchingAnswer.score)}`}>{matchingAnswer.score}/10</span>
                          </div>
                          
                          {matchingAnswer.type === 'coding' && matchingAnswer.codeReview?.passed != null && (
                            <div style={{fontSize:'0.85rem', marginBottom:'10px'}}>
                              <strong>Passed:</strong> {matchingAnswer.codeReview.passed ? 'Yes' : 'No'}<br/>
                              <strong>Correctness:</strong> {matchingAnswer.codeReview.correctness}<br/>
                              <strong>Complexity:</strong> {matchingAnswer.codeReview.complexity}
                            </div>
                          )}

                          {matchingAnswer.improvements && matchingAnswer.improvements.length > 0 && (
                            <div style={{ marginTop: '10px' }}>
                              <strong style={{ color: '#10b981', fontSize: '0.85rem' }}>Improvements:</strong>
                              <ul style={{ paddingLeft: '20px', margin: '5px 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                                {matchingAnswer.improvements.map((imp, i) => <li key={i}>{imp}</li>)}
                              </ul>
                            </div>
                          )}
                          {matchingAnswer.redFlags && matchingAnswer.redFlags.length > 0 && (
                            <div style={{ marginTop: '10px' }}>
                              <strong style={{ color: '#ef4444', fontSize: '0.85rem' }}>Red Flags:</strong>
                              <ul style={{ paddingLeft: '20px', margin: '5px 0', fontSize: '0.85rem', color: '#fca5a5' }}>
                                {matchingAnswer.redFlags.map((rf, i) => <li key={i}>{rf}</li>)}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
             <p style={{ color: 'var(--text-secondary)' }}>No transcript recorded for this session.</p>
          )}
        </div>
      </div>
    );
  };

  const renderAISummary = () => (
    <div style={{ maxWidth: '800px', margin: '0 auto' }}>
       <h2 style={{ fontSize: '1.8rem', marginBottom: '30px' }}>AI Career Interview Summary</h2>
       
       {!aiSummary && !isGeneratingSummary && (
         <div style={{ background: 'var(--surface-color)', padding: '40px', borderRadius: '16px', textAlign: 'center', border: '1px solid var(--glass-border)' }}>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '20px' }}>Generate a comprehensive breakdown of your strengths, weaknesses, and trends across all past interviews.</p>
            <button className="btn-primary" onClick={handleGenerateSummary} style={{ maxWidth: '250px' }}>{connection ? 'Generate Summary' : 'Connect Groq'}</button>
            {summaryError && <p style={{color: '#ef4444', marginTop: '10px'}}>{summaryError}</p>}
         </div>
       )}

       {isGeneratingSummary && (
         <div style={{ textAlign: 'center', padding: '50px' }}>
           <div className="spinner" style={{ margin: '0 auto 20px' }}></div>
           <p style={{ color: 'var(--text-secondary)' }}>Analyzing past sessions. This might take a moment...</p>
         </div>
       )}

       {aiSummary && !isGeneratingSummary && (
         <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div style={{ background: 'var(--surface-color)', padding: '25px', borderRadius: '16px', border: '1px solid var(--glass-border)' }}>
              <h3 style={{fontSize: '1.3rem', marginBottom: '15px', color: '#60a5fa'}}>Overall Summary</h3>
              <p style={{color: '#e6edf3', lineHeight: '1.6'}}>{aiSummary.overallSummary}</p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
              <div style={{ background: 'rgba(16, 185, 129, 0.1)', padding: '20px', borderRadius: '16px', border: '1px solid #10b981' }}>
                <h3 style={{fontSize: '1.1rem', marginBottom: '10px', color: '#10b981'}}>Key Strengths</h3>
                <ul style={{ paddingLeft: '20px', color: '#e6edf3', fontSize: '0.95rem', lineHeight: '1.5' }}>
                  {aiSummary.strengths?.map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              </div>
              <div style={{ background: 'rgba(239, 68, 68, 0.1)', padding: '20px', borderRadius: '16px', border: '1px solid #ef4444' }}>
                <h3 style={{fontSize: '1.1rem', marginBottom: '10px', color: '#ef4444'}}>Recurring Weaknesses</h3>
                <ul style={{ paddingLeft: '20px', color: '#e6edf3', fontSize: '0.95rem', lineHeight: '1.5' }}>
                  {aiSummary.recurringWeaknesses?.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
            </div>

            <div style={{ background: 'var(--surface-color)', padding: '25px', borderRadius: '16px', border: '1px solid var(--glass-border)' }}>
              <h3 style={{fontSize: '1.2rem', marginBottom: '15px'}}>Performance Trends</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', fontSize: '0.95rem' }}>
                <div><strong style={{color: '#8b949e'}}>Communication:</strong> {aiSummary.communicationTrends}</div>
                <div><strong style={{color: '#8b949e'}}>Technical:</strong> {aiSummary.technicalTrends}</div>
                <div><strong style={{color: '#8b949e'}}>Behavioral:</strong> {aiSummary.behavioralTrends}</div>
                <div><strong style={{color: '#8b949e'}}>Coding:</strong> {aiSummary.codingTrends}</div>
              </div>
            </div>

            <div style={{ background: 'rgba(59, 130, 246, 0.1)', padding: '25px', borderRadius: '16px', border: '1px solid #3b82f6' }}>
              <h3 style={{fontSize: '1.2rem', marginBottom: '15px', color: '#60a5fa'}}>Actionable Improvement Plan</h3>
              <ul style={{ paddingLeft: '20px', color: '#e6edf3', fontSize: '0.95rem', lineHeight: '1.6' }}>
                {aiSummary.improvementPlan?.map((p, i) => <li key={i}>{p}</li>)}
              </ul>
            </div>

            <button className="btn-secondary" onClick={handleGenerateSummary} style={{ width: 'auto', alignSelf: 'center', marginTop: '10px' }}>
              Regenerate Summary
            </button>
         </div>
       )}
    </div>
  );

  return (
    <div className="dashboard-container">
      <div className="sidebar">
        <div className="sidebar-logo"><b>IC</b> Interview Coach</div>
        
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <button className={`nav-link ${currentView === 'home' ? 'active' : ''}`} onClick={() => setCurrentView('home')}>
            Dashboard
          </button>
          <button className={`nav-link ${currentView === 'new' ? 'active' : ''}`} onClick={() => setCurrentView('new')}>
            New Interview
          </button>
          <button className={`nav-link ${(currentView === 'history' || currentView === 'detail') ? 'active' : ''}`} onClick={() => { fetchSessions(); setCurrentView('history'); }}>
            History
          </button>
          <button className={`nav-link ${currentView === 'summary' ? 'active' : ''}`} onClick={() => setCurrentView('summary')}>
            AI Summary
          </button>
          <button className={'nav-link ' + (currentView==='settings'?'active':'')} onClick={()=>settings()}>AI settings</button>
        </div>

        <button className="nav-link" onClick={handleLogout} style={{ color: '#ef4444' }}>
          Logout
        </button>
      </div>

      <main className="dashboard-main">
        {currentView === 'settings' && <AISettings active={connection} onChange={setConnection} onDone={()=>setCurrentView(destination)} />}
        {currentView === 'home' && renderHome()}
        {currentView === 'new' && renderNewInterview()}
        {currentView === 'preview' && renderPreview()}
        {currentView === 'history' && renderHistory()}
        {currentView === 'detail' && renderSessionDetail()}
        {currentView === 'summary' && renderAISummary()}
      </main>
    </div>
  );
};

export default Dashboard;
