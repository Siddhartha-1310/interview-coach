import React from 'react';

const GapAnalysisCard = ({ analysis }) => {
  if (!analysis) return null;

  const { matchedSkills = [], missingSkills = [], probableInterviewFocus = [], suggestedPrepAreas = [] } = analysis;

  return (
    <div style={{
      background: 'var(--surface-color)', 
      padding: '25px', 
      borderRadius: '16px', 
      border: '1px solid #3b82f6', 
      marginBottom: '30px'
    }}>
      <h3 style={{ fontSize: '1.3rem', marginBottom: '15px', color: '#60a5fa', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span>🔍</span> Resume vs Job Description Gap Analysis
      </h3>
      
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
        <div style={{ background: 'rgba(16, 185, 129, 0.1)', padding: '15px', borderRadius: '12px', border: '1px solid #10b981' }}>
          <h4 style={{ color: '#10b981', marginBottom: '10px' }}>Matched Skills</h4>
          {matchedSkills.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: '20px', color: '#e6edf3', fontSize: '0.9rem' }}>
              {matchedSkills.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
          ) : (
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>No matches found.</p>
          )}
        </div>

        <div style={{ background: 'rgba(239, 68, 68, 0.1)', padding: '15px', borderRadius: '12px', border: '1px solid #ef4444' }}>
          <h4 style={{ color: '#ef4444', marginBottom: '10px' }}>Missing Skills / Gaps</h4>
          {missingSkills.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: '20px', color: '#e6edf3', fontSize: '0.9rem' }}>
              {missingSkills.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
          ) : (
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>No obvious gaps.</p>
          )}
        </div>
      </div>

      <div style={{ marginTop: '20px' }}>
        <h4 style={{ color: '#e6edf3', marginBottom: '10px' }}>Probable Interview Focus</h4>
        {probableInterviewFocus.length > 0 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {probableInterviewFocus.map((f, i) => (
              <span key={i} style={{ background: '#30363d', padding: '4px 10px', borderRadius: '12px', fontSize: '0.85rem', color: '#e6edf3' }}>
                {f}
              </span>
            ))}
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>N/A</p>
        )}
      </div>

      {suggestedPrepAreas.length > 0 && (
        <div style={{ marginTop: '20px', padding: '15px', background: 'rgba(245, 158, 11, 0.1)', borderRadius: '12px', border: '1px solid #f59e0b' }}>
          <h4 style={{ color: '#f59e0b', marginBottom: '10px' }}>Suggested Prep Areas</h4>
          <ul style={{ margin: 0, paddingLeft: '20px', color: '#e6edf3', fontSize: '0.9rem' }}>
            {suggestedPrepAreas.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
};

export default GapAnalysisCard;
