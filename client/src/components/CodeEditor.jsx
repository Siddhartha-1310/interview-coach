import { useState } from 'react';
import Editor from '@monaco-editor/react';

const CodeEditor = ({ questionObj, onSubmit, onClose }) => {
  const [currentCode, setCurrentCode] = useState(questionObj?.boilerplate || '# Write your Python solution here\n\n');
  const [runResults, setRunResults] = useState(null);
  const [submitResults, setSubmitResults] = useState(null);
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


  const handleEditorChange = (value) => {
    setCurrentCode(value || '');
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
          </div>
        </div>

        {/* Right Side: Editor & Console */}
        <div className="code-panel editor-side">
          <div className="editor-top">
            <div className="panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Editor ({questionObj?.codingLanguage || 'python'})</span>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button 
                  onClick={handleSubmit} 
                  disabled={isSubmitting || !!submitResults || !currentCode.trim()}
                  className="btn-submit"
                >
                  {isSubmitting ? "Submitting..." : "Submit Code"}
                </button>
                <button disabled={isSubmitting || !!submitResults} aria-label="Close editor" onClick={onClose} className="btn-close-editor">X</button>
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
            <div className="panel-header">Static AI review</div>
            <div className="console-content" aria-live="polite">
              {runResults?.error || submitResults?.reply || (isSubmitting ? 'Reviewing…' :
                'Submit for feedback on logic, complexity and edge cases. Code will not be executed.')}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CodeEditor;
