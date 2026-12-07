import { DiscoverySection } from './DiscoverySection';
import { HostVoiceButton } from './Hardware';
import { MoodButton } from './MoodButton';
import { StationSection } from './StationSection';
import { BackKey, RequestKey, SkipKey } from './TransportKeys';

/** Screen 2 below the mini player: stations, discovery, mood, then back · Request · skip. */
export function RadioPanelBody({ active }: { active: boolean }) {
  return (
    <div className="radio-body" inert={!active}>
      <StationSection />
      <DiscoverySection />
      <div className="mood-row">
        <MoodButton />
      </div>
      <div className="transport transport--panel">
        <BackKey />
        <RequestKey />
        <SkipKey />
        <HostVoiceButton size="lg" className="transport__voice" />
      </div>
    </div>
  );
}
