import { DiscoverySection } from './DiscoverySection';
import { HostVoiceButton } from './Hardware';
import { MoodButton } from './MoodButton';
import { StationSection } from './StationSection';
import { BackKey, PlayKey, SkipKey, SurpriseKey } from './TransportKeys';

/** Screen 2 below the mini player: stations, discovery, mood, Surprise me, transport. */
export function RadioPanelBody({ active }: { active: boolean }) {
  return (
    <div className="radio-body" inert={!active}>
      <StationSection />
      <DiscoverySection />
      <div className="mood-row">
        <MoodButton />
        <SurpriseKey />
      </div>
      <div className="transport transport--panel">
        <BackKey />
        <PlayKey />
        <SkipKey />
        <HostVoiceButton size="lg" className="transport__voice" />
      </div>
    </div>
  );
}
