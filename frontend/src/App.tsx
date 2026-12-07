import { ConnectScreen } from './components/ConnectScreen';
import { IntroScreen } from './components/IntroScreen';
import { MoodSheet } from './components/MoodSheet';
import { MoreMenu } from './components/MoreMenu';
import { Pager } from './components/Pager';
import { StudyEndScreen } from './components/StudyEndScreen';
import { useRadio } from './state/context';
import { RadioProvider } from './state/RadioProvider';

export default function App() {
  return (
    <RadioProvider>
      <Shell />
    </RadioProvider>
  );
}

function Shell() {
  const { state } = useRadio();
  const ready = state.session.status === 'signed-in' || state.session.status === 'demo';

  return (
    <div className="stage">
      <main className="app">
        {/* Skin decoration: silver rails (radio) or bubbles (Y2K). CSS shows the right ones. */}
        <span className="rail rail--left" aria-hidden="true" />
        <span className="rail rail--right" aria-hidden="true" />
        <span className="bubble bubble--1" aria-hidden="true" />
        <span className="bubble bubble--2" aria-hidden="true" />
        <span className="bubble bubble--3" aria-hidden="true" />

        {ready && state.intro !== 'done' ? (
          <IntroScreen />
        ) : ready ? (
          <>
            <Pager />
            <MoodSheet />
          </>
        ) : (
          <ConnectScreen />
        )}
        <StudyEndScreen />
        <MoreMenu />
      </main>
    </div>
  );
}
