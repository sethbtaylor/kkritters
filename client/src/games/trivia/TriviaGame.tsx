// Animal Trivia: the server sends questions without answers and checks each answer itself.
import { useEffect, useRef, useState } from 'react';
import type { TriviaAnswerResponse, TriviaQuestionDTO } from '@kk/shared';
import { gamesApi } from '../../api/hooks.ts';
import { useToast } from '../../components/Toast.tsx';

interface Props {
  gameId: string;
  sessionId: string;
  questions: TriviaQuestionDTO[];
  secondsPerQuestion: number;
  onEnd: () => void;
}

export function TriviaGame({ gameId, sessionId, questions, secondsPerQuestion, onEnd }: Props) {
  const toast = useToast();
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [result, setResult] = useState<TriviaAnswerResponse | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [timeLeft, setTimeLeft] = useState(secondsPerQuestion);
  const answering = useRef(false);

  const question = questions[index]!;

  const answer = async (choice: number) => {
    if (answering.current || result) return;
    answering.current = true;
    setPicked(choice);
    try {
      const res = await gamesApi.answer(gameId, { sessionId, index, choice });
      setResult(res);
      if (res.correct) setCorrectCount((n) => n + 1);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      answering.current = false;
    }
  };

  // Per-question countdown; running out counts as a wrong answer.
  useEffect(() => {
    if (result) return;
    setTimeLeft(secondsPerQuestion);
    const started = Date.now();
    const id = setInterval(() => {
      const left = Math.max(0, secondsPerQuestion - (Date.now() - started) / 1000);
      setTimeLeft(left);
      if (left <= 0) {
        clearInterval(id);
        void answer(-1);
      }
    }, 200);
    return () => clearInterval(id);
    // Restart the timer for each new question.
  }, [index, result === null]);

  const next = () => {
    if (index + 1 >= questions.length) {
      onEnd();
      return;
    }
    setIndex((i) => i + 1);
    setPicked(null);
    setResult(null);
  };

  return (
    <div className="trivia card">
      <div className="trivia__top">
        <span className="hud-pill">
          Question {index + 1} of {questions.length}
        </span>
        <span className="hud-pill hud-pill--mint">{correctCount} right</span>
      </div>
      <div className="trivia__timer" aria-hidden>
        <div className="trivia__timer-fill" style={{ width: `${(timeLeft / secondsPerQuestion) * 100}%` }} />
      </div>
      <h2 className="trivia__question">{question.question}</h2>
      <div className="trivia__choices">
        {question.choices.map((choice, i) => {
          let state = '';
          if (result) {
            if (i === result.correctChoice) state = 'is-right';
            else if (i === picked) state = 'is-wrong';
            else state = 'is-faded';
          }
          return (
            <button key={i} className={`trivia__choice ${state}`} onClick={() => answer(i)} disabled={!!result || picked !== null}>
              {choice}
            </button>
          );
        })}
      </div>
      {result && (
        <div className={`trivia__fact ${result.correct ? 'is-right' : 'is-wrong'}`}>
          <strong>{result.correct ? 'Correct!' : picked === -1 ? "Time's up!" : 'Not quite!'}</strong> {result.fact}
          <button className="btn btn--sun" onClick={next} autoFocus>
            {index + 1 >= questions.length ? 'See results' : 'Next question'}
          </button>
        </div>
      )}
    </div>
  );
}
