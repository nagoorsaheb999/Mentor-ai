import { useState, useEffect, useCallback } from 'react';
import { getVapiClient } from '@/lib/vapi';
import { buildInterviewPrompt } from '@/ai/prompts/master';

const isEjectionOrMeetingEnded = (err: any): boolean => {
  if (!err) return false;
  try {
    const str = (
      typeof err === 'string'
        ? err
        : JSON.stringify(err)
    ).toLowerCase();

    return (
      str.includes('meeting ended') ||
      str.includes('meeting has ended') ||
      str.includes('ejection') ||
      str.includes('ejected') ||
      str.includes('participant ejected')
    );
  } catch {
    return false;
  }
};

const getErrorMessage = (err: any): string => {
  if (!err) return 'An error occurred during the call.';
  if (typeof err === 'string') return err;
  if (typeof err.message === 'string') return err.message;
  if (typeof err.errorMsg === 'string') return err.errorMsg;
  if (typeof err.error === 'string') return err.error;
  if (typeof err.error?.message === 'string') return err.error.message;
  if (typeof err.error?.errorMsg === 'string') return err.error.errorMsg;
  if (typeof err.error?.msg === 'string') return err.error.msg;
  if (typeof err.error?.message?.msg === 'string') return err.error.message.msg;
  if (typeof err.error?.error?.msg === 'string') return err.error.error.msg;
  try {
    return JSON.stringify(err);
  } catch {
    return 'An error occurred during the call.';
  }
};

export const useVapi = () => {
  const [vapi] = useState(() => getVapiClient());
  const [isCallActive, setIsCallActive] = useState(false);
  const [transcript, setTranscript] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    vapi.on('call-start', () => {
      setIsCallActive(true);
      setError(null);
    });
    vapi.on('call-end', () => setIsCallActive(false));
    vapi.on('error', (e: any) => {
      // Vapi and Daily.co trigger an ejection event when the assistant or server ends the call.
      // Treat this as a natural call completion, not an application error.
      if (isEjectionOrMeetingEnded(e)) {
        console.log('Voice call ended naturally by assistant/server.');
        setIsCallActive(false);
        return;
      }
      
      const errMsg = getErrorMessage(e);
      console.error('VAPI error:', e);
      setError(errMsg);
    });
    vapi.on('message', (msg: any) => {
      if (msg.type === 'transcript') {
        const rawText = (msg.transcript || msg.text || '').trim();
        if (!rawText) return;

        const role = msg.role;
        const isFinal = msg.transcriptType === 'final';

        setTranscript((prev) => {
          const newTranscript = [...prev];
          const lastIdx = newTranscript.length - 1;
          const currentEntry = lastIdx >= 0 ? newTranscript[lastIdx] : null;

          if (currentEntry && currentEntry.role === role) {
            let committed = currentEntry.committedText || '';

            if (isFinal) {
              if (!committed) {
                committed = rawText;
              } else if (rawText.startsWith(committed)) {
                committed = rawText;
              } else if (committed.endsWith(rawText)) {
                // already included
              } else {
                committed = `${committed} ${rawText}`;
              }

              newTranscript[lastIdx] = {
                ...currentEntry,
                role,
                committedText: committed,
                transcript: committed,
                text: committed,
                transcriptType: 'final',
              };
            } else {
              // Live interim partial text while speaker is actively talking
              let displayText = '';
              if (!committed) {
                displayText = rawText;
              } else if (rawText.startsWith(committed)) {
                displayText = rawText;
              } else {
                displayText = `${committed} ${rawText}`;
              }

              newTranscript[lastIdx] = {
                ...currentEntry,
                role,
                transcript: displayText,
                text: displayText,
                transcriptType: 'partial',
              };
            }
          } else {
            // Role switched or first turn
            const committed = isFinal ? rawText : '';
            newTranscript.push({
              ...msg,
              role,
              committedText: committed,
              transcript: rawText,
              text: rawText,
              transcriptType: msg.transcriptType || (isFinal ? 'final' : 'partial'),
            });
          }

          return newTranscript;
        });
      }
    });
    return () => {
      vapi.removeAllListeners();
    };
  }, [vapi]);

  const startCall = useCallback(async (jobRole: string, interviewType: string, candidateName: string, experienceLevel: string) => {
    try {
      setError(null);
      
      const systemPrompt = buildInterviewPrompt({
        candidateName,
        jobRole,
        experienceLevel,
        interviewType: interviewType as any
      });

      await vapi.start('cd47e748-3afe-42d6-a33b-275b8252291c', {
        model: {
          provider: 'openai',
          model: 'gpt-4o',
          messages: [{ role: 'system', content: systemPrompt }]
        }
      });
    } catch (e: any) {
      if (isEjectionOrMeetingEnded(e)) {
        console.log('Call concluded naturally (ejection/meeting ended).');
        setIsCallActive(false);
        return;
      }
      const errMsg = getErrorMessage(e);
      console.error('Failed to start VAPI call', e);
      setError(errMsg);
    }
  }, [vapi]);

  const endCall = useCallback(() => {
    try {
      vapi.stop();
    } catch (e: any) {
      console.log('Suppressed vapi.stop error:', e);
    }
  }, [vapi]);

  return { isCallActive, transcript, startCall, endCall, error };
};
