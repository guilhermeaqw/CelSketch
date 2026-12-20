import { memo } from 'react';
import { LayerAdjustments } from '../LayerAdjustments';
import type { DrawingLayer } from '../../types/harmony';
import type { useTimelineSelection } from './useTimelineSelection';
import { TimelineFrameMenu } from './TimelineFrameMenu';
import { TimelineLayerMenu } from './TimelineLayerMenu';
import { useTimelineMenus } from './useTimelineMenus';

export { useTimelineMenus };

interface MenuProps {
  menus: ReturnType<typeof useTimelineMenus>;
  selection: ReturnType<typeof useTimelineSelection>;
  layers: DrawingLayer[];
  selectedLayerIds: string[];
  totalFrames: number;
}

export const TimelineMenus = memo(function TimelineMenus({ menus, selection, layers, selectedLayerIds, totalFrames }: MenuProps) {
  const { adjustId, setAdjustId } = menus;
  return (
    <>
      {menus.frameMenu && (
        <TimelineFrameMenu menus={menus} selection={selection} layers={layers} totalFrames={totalFrames} />
      )}
      {adjustId && <LayerAdjustments key={adjustId} id={adjustId} close={() => setAdjustId(null)} />}
      {menus.layerMenu && (
        <TimelineLayerMenu menus={menus} layers={layers} selectedLayerIds={selectedLayerIds} />
      )}
    </>
  );
});
