import { useRadio } from '../state/context';

/** Shown when a study session is over: the music stops and the participant hands back the device. */
export function StudyEndScreen() {
  const { state, dispatch } = useRadio();
  if (!state.study?.endedAt) return null;
  return (
    <section className="study-end" role="dialog" aria-modal="true" aria-labelledby="study-end-title">
      <div className="study-end__body">
        <p className="study-end__title" id="study-end-title">
          Session complete
        </p>
        <p className="study-end__text">Thank you! Please let the researcher know you're done.</p>
      </div>
      <button type="button" className="link-btn study-end__researcher" onClick={() => dispatch({ type: 'menu/open' })}>
        Researcher
      </button>
    </section>
  );
}
