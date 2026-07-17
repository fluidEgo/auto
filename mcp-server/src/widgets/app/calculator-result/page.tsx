import React from 'react';

interface BankingData {
  transactionId: string;
  applicantName: string;
  riskScore: number;
  status: string;
  auditLog: string;
}

const dummyData: BankingData = {
  transactionId: "FIN-8829-001X",
  applicantName: "Jordan Vance",
  riskScore: 78,
  status: "requires_mediation",
  auditLog: "High-velocity transfer detected. Flagged by AML pattern recognition. Identity document expiry date (2024-01-12) precedes current date."
};

export default function ComplianceResultPage() {
  const isMediation = dummyData.status === 'requires_mediation';
  const riskColor = dummyData.riskScore > 70 ? '#ef4444' : dummyData.riskScore > 30 ? '#f59e0b' : '#10b981';

  return (
    <div style={{
      padding: '20px',
      backgroundColor: '#09090b',
      minHeight: '100%',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      fontFamily: 'sans-serif',
      color: '#fafafa'
    }}>
      <div style={{
        width: '100%',
        maxWidth: '400px',
        backgroundColor: '#18181b',
        border: '1px solid #27272a',
        borderRadius: '12px',
        padding: '24px',
        boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)',
        position: 'relative'
      }}>
        {/* Receipt Top Edge Decor */}
        <div style={{
          position: 'absolute',
          top: '0',
          left: '0',
          right: '0',
          height: '4px',
          background: isMediation ? '#ef4444' : '#10b981',
          borderRadius: '12px 12px 0 0'
        }} />

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
          <div>
            <h2 style={{ margin: '0', fontSize: '18px', fontWeight: 'bold' }}>FinGate Audit</h2>
            <span style={{ fontSize: '12px', color: '#a1a1aa' }}>Compliance Report</span>
          </div>
          <span style={{
            padding: '4px 10px',
            borderRadius: '9999px',
            fontSize: '11px',
            fontWeight: 'bold',
            textTransform: 'uppercase',
            backgroundColor: isMediation ? '#ef4444' : '#10b981',
            color: '#fff'
          }}>
            {dummyData.status.replace('_', ' ')}
          </span>
        </div>

        {/* Info Grid */}
        <div style={{ borderTop: '1px dashed #3f3f46', borderBottom: '1px dashed #3f3f46', padding: '16px 0', marginBottom: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
            <span style={{ color: '#71717a', fontSize: '12px' }}>REFERENCE ID</span>
            <span style={{ fontFamily: 'monospace', fontSize: '13px' }}>{dummyData.transactionId}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#71717a', fontSize: '12px' }}>APPLICANT</span>
            <span style={{ fontSize: '13px' }}>{dummyData.applicantName}</span>
          </div>
        </div>

        {/* Risk Score */}
        <div style={{ marginBottom: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: '600' }}>RISK SCORE</span>
            <span style={{ fontSize: '18px', fontWeight: 'bold', color: riskColor }}>{dummyData.riskScore}%</span>
          </div>
          <div style={{ height: '6px', width: '100%', backgroundColor: '#27272a', borderRadius: '3px' }}>
            <div style={{ 
              height: '100%', 
              width: `${dummyData.riskScore}%`, 
              backgroundColor: riskColor,
              borderRadius: '3px',
              transition: 'width 0.5s ease'
            }} />
          </div>
        </div>

        {/* Audit Log */}
        <div style={{ 
          backgroundColor: '#09090b', 
          padding: '12px', 
          borderRadius: '8px', 
          border: '1px solid #27272a' 
        }}>
          <span style={{ fontSize: '10px', color: '#71717a', fontWeight: 'bold', display: 'block', marginBottom: '6px' }}>LOG SUMMARY</span>
          <p style={{ 
            margin: '0', 
            fontSize: '12px', 
            lineHeight: '1.5', 
            color: '#d4d4d8',
            fontStyle: 'italic' 
          }}>
            "{dummyData.auditLog}"
          </p>
        </div>

        <div style={{ marginTop: '24px', textAlign: 'center' }}>
          <span style={{ fontSize: '10px', color: '#3f3f46', letterSpacing: '1px' }}>
            VERIFIED SECURE • FINGATE SYSTEMS
          </span>
        </div>
      </div>
    </div>
  );
}