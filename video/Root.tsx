import React from 'react';
import { Composition } from 'remotion';
import {
  FILM_DURATION_FRAMES,
  FILM_FPS,
  FILM_HEIGHT,
  FILM_WIDTH,
  RelayLaunchFilm,
} from './RelayLaunchFilm';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="RelayLaunchFilm"
      component={RelayLaunchFilm}
      durationInFrames={FILM_DURATION_FRAMES}
      fps={FILM_FPS}
      width={FILM_WIDTH}
      height={FILM_HEIGHT}
    />
  );
};
