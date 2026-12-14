import { useState } from 'react';
import type { UserPrompt } from '../../shared/types';

interface AskCardProps {
  ask: UserPrompt;
  onAnswer: (id: string, value: string) => void;
}

/**
 * A question from the model. The run is paused until the user picks an option
 * or types an answer, so this sits inline in the transcript rather than as a
 * modal that could be dismissed by accident.
 */
export function AskCard({ ask, onAnswer }: AskCardProps) {
  const [draft, setDraft] = useState('');

  if (ask.status !== 'pending') {
    return (
      <div className="ask" data-state={ask.status}>
        <div className="ask-question">{ask.question}</div>
        <div className="ask-result">
          {ask.status === 'answered' ? `已选择：${ask.answer}` : '会话已结束，未回答'}
        </div>
      </div>
    );
  }

  const submit = () => {
    const value = draft.trim();
    if (!value) return;
    onAnswer(ask.id, value);
  };

  return (
    <div className="ask" data-state="pending">
      <div className="ask-question">{ask.question}</div>

      {ask.options.length > 0 ? (
        <div className="ask-options">
          {ask.options.map((option) => (
            <button
              key={option.label}
              type="button"
              className="ask-option"
              onClick={() => onAnswer(ask.id, option.label)}
            >
              <span className="ask-option-label">{option.label}</span>
              {option.description ? <span className="ask-option-desc">{option.description}</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      {ask.allowFreeText ? (
        <div className="ask-input">
          <input
            className="ask-field"
            value={draft}
            placeholder={ask.options.length > 0 ? '或者自己描述…' : '描述一下你的想法…'}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
          />
          <button type="button" className="ask-send" onClick={submit} disabled={!draft.trim()}>
            发送
          </button>
        </div>
      ) : null}
    </div>
  );
}