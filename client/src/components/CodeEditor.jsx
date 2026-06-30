import React, { useState, useEffect } from 'react';
import Editor from '@monaco-editor/react';

const CodeEditor = ({ questionObj, onRun, onSubmit, onClose }) => {
  const [currentCode, setCurrentCode] = useState(questionObj?.boilerplate || '# Write your Python solution here\n\n');
  const [runResults, setRunResults] = useState(null);
  const [submitResults, setSubmitResults] = useState(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showToast, setShowToast] = useState(false);

  const handleEditorDidMount = (editor, monaco) => {
    editor.onKeyDown((e) => {
      const isCopy  = (e.ctrlKey || e.metaKey) && e.keyCode === monaco.KeyCode.KeyC;
      const isPaste = (e.ctrlKey || e.metaKey) && e.keyCode === monaco.KeyCode.KeyV;
      const isCut   = (e.ctrlKey || e.metaKey) && e.keyCode === monaco.KeyCode.KeyX;
      if (isCopy || isPaste || isCut) {
        e.preventDefault();
        e.stopPropagation();
        setShowToast(true);
        setTimeout(() => setShowToast(false), 3000);
      }
    });

    editor.getDomNode().addEventListener('contextmenu', (e) => {
      e.preventDefault();
      setShowToast(true);
      setTimeout(() => setShowToast(false), 3000);
    });
  };

  useEffect(() => {
    if (questionObj?.boilerplate) {
      setCurrentCode(questionObj.boilerplate);
    }
  }, [questionObj]);

  const handleEditorChange = (value) => {
    setCurrentCode(value || '');
  };

  const handleRun = async () => {
    setIsRunning(true);
    setRunResults(null);
    setSubmitResults(null);
    try {
      const result = await onRun(currentCode, questionObj.codingLanguage || 'python');
      setRunResults(result);
    } catch (e) {
      setRunResults({ error: e.message });
    } finally {
      setIsRunning(false);
    }
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    setRunResults(null);
    setSubmitResults(null);
    try {
      const result = await onSubmit(currentCode, questionObj.codingLanguage || 'python');
      if (result) {
        setSubmitResults(result);
      }
    } catch (e) {
      setRunResults({ error: e.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderTestResults = (results, summary) => {
    if (!results || !summary) return null;
    return (
      <div className="console-results">
        <div className="console-summary">
          {summary.errorMessage ? (
            <span style={{color: '#ef4444'}}>Error: {summary.errorMessage}</span>
          ) : summary.runtimeError ? (
            <span style={{color: '#ef4444'}}>Runtime Error occurred</span>
          ) : summary.timedOut ? (
            <span style={{color: '#f59e0b'}}>Timeout Exceeded (5s)</span>
          ) : (
            <span style={{color: summary.passed === summary.total ? '#10b981' : '#f59e0b'}}>
              Passed {summary.passed} / {summary.total} Sample Tests
            </span>
          )}
        </div>
        <div className="test-results-list">
          {results.map((res, i) => (
            <div key={res.id || i} className={`test-result-item ${res.passed ? 'passed' : res.error ? 'error' : 'failed'}`}>
              <div>
                <strong>Test {i+1}:</strong>{' '}
                {res.passed ? '✅ Passed' : res.error ? (res.timedOut ? '⏳ Timed Out' : '⚠️ Error') : '❌ Failed'}
              </div>
              {res.error ? (
                <pre className="error-trace">{res.error}</pre>
              ) : (
                <>
                  <div className="res-row"><span>Input:</span> <code>{res.input}</code></div>
                  {!res.passed && (
                    <>
                      <div className="res-row"><span>Expected:</span> <code>{res.expectedOutput}</code></div>
                      <div className="res-row"><span>Actual:</span> <code>{res.actualOutput || "None"}</code></div>
                    </>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderSubmitResults = () => {
    if (!submitResults || !submitResults.codeReview) return null;
    const { codeReview, scoreResult } = submitResults;
    // scoreResult might be null if we returned it flattened, let's use codeReview directly
    // Wait, interview.controller.js submitCode returns:
    // { action: "scored", reply: "...", spokenSummary: "...", codeReview: {...} }
    // Inside codeReview we have: passedSampleTests, passedHiddenTests, etc.
    
    return (
      <div className="console-results">
        <div style={{ display: 'flex', gap: '16px', marginBottom: '16px', flexWrap: 'wrap' }}>
          <div className="stat-card" style={{ padding: '12px', flex: 1, minWidth: '150px' }}>
            <div style={{ fontSize: '12px', color: '#8b949e' }}>Sample Tests</div>
            <div style={{ fontSize: '18px', fontWeight: 'bold', color: codeReview.passedSampleTests === codeReview.totalSampleTests ? '#10b981' : '#f59e0b' }}>
              {codeReview.passedSampleTests} / {codeReview.totalSampleTests}
            </div>
          </div>
          <div className="stat-card" style={{ padding: '12px', flex: 1, minWidth: '150px' }}>
            <div style={{ fontSize: '12px', color: '#8b949e' }}>Hidden Tests</div>
            <div style={{ fontSize: '18px', fontWeight: 'bold', color: codeReview.passedHiddenTests === codeReview.totalHiddenTests ? '#10b981' : '#f59e0b' }}>
              {codeReview.passedHiddenTests} / {codeReview.totalHiddenTests}
            </div>
          </div>
          <div className="stat-card" style={{ padding: '12px', flex: 1, minWidth: '150px' }}>
            <div style={{ fontSize: '12px', color: '#8b949e' }}>Score</div>
            <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#3b82f6' }}>
              {codeReview.codeScore} / 10
            </div>
          </div>
        </div>

        {codeReview.codeReview && (
          <div className="review-sections" style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {codeReview.codeReview.strengths?.length > 0 && (
              <div style={{ background: 'rgba(16,185,129,0.1)', padding: '12px', borderRadius: '8px', border: '1px solid rgba(16,185,129,0.2)' }}>
                <h4 style={{ color: '#10b981', margin: '0 0 8px 0' }}>Strengths</h4>
                <ul style={{ margin: 0, paddingLeft: '20px' }}>{codeReview.codeReview.strengths.map((s,i)=><li key={i}>{s}</li>)}</ul>
              </div>
            )}
            {codeReview.codeReview.weaknesses?.length > 0 && (
              <div style={{ background: 'rgba(239,68,68,0.1)', padding: '12px', borderRadius: '8px', border: '1px solid rgba(239,68,68,0.2)' }}>
                <h4 style={{ color: '#ef4444', margin: '0 0 8px 0' }}>Weaknesses</h4>
                <ul style={{ margin: 0, paddingLeft: '20px' }}>{codeReview.codeReview.weaknesses.map((s,i)=><li key={i}>{s}</li>)}</ul>
              </div>
            )}
            {codeReview.codeReview.edgeCaseIssues?.length > 0 && (
              <div style={{ background: 'rgba(245,158,11,0.1)', padding: '12px', borderRadius: '8px', border: '1px solid rgba(245,158,11,0.2)' }}>
                <h4 style={{ color: '#f59e0b', margin: '0 0 8px 0' }}>Edge Case Issues</h4>
                <ul style={{ margin: 0, paddingLeft: '20px' }}>{codeReview.codeReview.edgeCaseIssues.map((s,i)=><li key={i}>{s}</li>)}</ul>
              </div>
            )}
            {codeReview.codeReview.optimizationSuggestions?.length > 0 && (
              <div style={{ background: 'rgba(59,130,246,0.1)', padding: '12px', borderRadius: '8px', border: '1px solid rgba(59,130,246,0.2)' }}>
                <h4 style={{ color: '#3b82f6', margin: '0 0 8px 0' }}>Optimization Suggestions</h4>
                <ul style={{ margin: 0, paddingLeft: '20px' }}>{codeReview.codeReview.optimizationSuggestions.map((s,i)=><li key={i}>{s}</li>)}</ul>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="code-overlay">
      <div className="code-editor-layout">
        {/* Left Panel: Problem Statement */}
        <div className="code-panel problem-panel">
          <div className="panel-header">
            <h3>{questionObj?.title || "Coding Problem"}</h3>
            {questionObj?.difficultyLabel && (
              <span style={{ fontSize: '0.8rem', background: '#30363d', padding: '2px 8px', borderRadius: '10px', marginLeft: '10px' }}>
                {questionObj.difficultyLabel}
              </span>
            )}
          </div>
          <div className="panel-content">
            <div className="problem-statement">
              <p>{questionObj?.problemStatement || questionObj?.question}</p>
            </div>
            
            {questionObj?.expectedConcepts && questionObj.expectedConcepts.length > 0 && (
              <div className="concepts-section" style={{ marginBottom: '15px' }}>
                <strong style={{ color: '#60a5fa', fontSize: '0.9rem' }}>Expected Concepts:</strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '5px' }}>
                  {questionObj.expectedConcepts.map((c, i) => (
                    <span key={i} style={{ background: 'rgba(59, 130, 246, 0.1)', color: '#93c5fd', padding: '2px 8px', borderRadius: '4px', fontSize: '0.8rem', border: '1px solid rgba(59, 130, 246, 0.3)' }}>
                      {c}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {questionObj?.constraints && questionObj.constraints.length > 0 && (
              <div className="constraints-section">
                <h4>Constraints</h4>
                <ul>
                  {questionObj.constraints.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
            {questionObj?.sampleTestCases && questionObj.sampleTestCases.length > 0 && (
              <div className="testcases-section">
                <h4>Sample Test Cases</h4>
                {questionObj.sampleTestCases.map((tc, i) => (
                  <div key={tc.id || i} className="testcase-card">
                    <div className="tc-input"><strong>Input:</strong> <code>{tc.input}</code></div>
                    <div className="tc-output"><strong>Expected:</strong> <code>{tc.expectedOutput}</code></div>
                    {tc.explanation && <div className="tc-explain"><strong>Explanation:</strong> {tc.explanation}</div>}
                  </div>
                ))}
              </div>
            )}
            {questionObj?.hiddenTestCases && questionObj.hiddenTestCases.length > 0 && (
              <div className="hidden-tests-indicator" style={{ marginTop: '15px', padding: '10px', background: 'rgba(245, 158, 11, 0.1)', borderRadius: '8px', border: '1px solid #f59e0b', fontSize: '0.85rem' }}>
                <span style={{ color: '#f59e0b', fontWeight: 'bold' }}>⚠️ Hidden Tests:</span> There are {questionObj.hiddenTestCases.length} hidden test cases that will be evaluated upon submission.
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Editor & Console */}
        <div className="code-panel editor-side">
          <div className="editor-top">
            <div className="panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Editor ({questionObj?.codingLanguage || 'python'})</span>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button 
                  onClick={handleRun} 
                  disabled={isRunning || isSubmitting}
                  className="btn-run"
                >
                  {isRunning ? "Running..." : "Run Code"}
                </button>
                <button 
                  onClick={handleSubmit} 
                  disabled={isRunning || isSubmitting}
                  className="btn-submit"
                >
                  {isSubmitting ? "Submitting..." : "Submit Code"}
                </button>
                <button onClick={onClose} className="btn-close-editor">X</button>
              </div>
            </div>
            <div className="editor-container" style={{ position: 'relative' }}>
              {showToast && (
                <div style={{
                  position: 'absolute', top: '10px', left: '50%', transform: 'translateX(-50%)',
                  background: 'rgba(239, 68, 68, 0.9)', color: 'white', padding: '8px 16px',
                  borderRadius: '4px', zIndex: 10, fontSize: '14px', pointerEvents: 'none'
                }}>
                  Copy-paste is disabled during the interview.
                </div>
              )}
              <Editor
                height="100%"
                language={questionObj?.codingLanguage || 'python'}
                theme="vs-dark"
                value={currentCode}
                onChange={handleEditorChange}
                onMount={handleEditorDidMount}
                options={{
                  fontSize: 14,
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  wordWrap: 'on'
                }}
              />
            </div>
          </div>

          <div className="editor-bottom">
            <div className="panel-header">Console Output</div>
            <div className="console-content">
              {isRunning && <div className="console-loading">Running tests...</div>}
              {isSubmitting && <div className="console-loading">Submitting code & generating AI review...</div>}
              {!isRunning && !isSubmitting && !runResults && !submitResults && <div className="console-empty">Run code or submit to see results here.</div>}
              
              {!isRunning && runResults && runResults.error && !runResults.results && (
                <div className="console-error">
                  <strong>Execution Error:</strong>
                  <pre>{runResults.error}</pre>
                </div>
              )}
              
              {!isRunning && runResults && runResults.results && renderTestResults(runResults.results, runResults.summary)}
              
              {!isSubmitting && submitResults && renderSubmitResults()}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CodeEditor;
