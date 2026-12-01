import { MoodSheet } from './components/MoodSheet';
import { MoreMenu } from './components/MoreMenu';
import { Pager } from './components/Pager';
import { RadioProvider } from './state/RadioProvider';

export default function App() {
  return (
    <RadioProvider>
      <div className="stage">
        <main className="app">
          {/* Skin decoration: silver rails (radio) or bubbles (Y2K). CSS shows the right ones. */}
          <span className="rail rail--left" aria-hidden="true" />
          <span className="rail rail--right" aria-hidden="true" />
          <span className="bubble bubble--1" aria-hidden="true" />
          <span className="bubble bubble--2" aria-hidden="true" />
          <span className="bubble bubble--3" aria-hidden="true" />

          <Pager />
          <MoodSheet />
          <MoreMenu />
        </main>
      </div>
    </RadioProvider>
  );
}
