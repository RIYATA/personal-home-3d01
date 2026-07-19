import { useCallback, useReducer } from "react";

function createInitialState({ initialMapTransitionId }) {
  return {
    mode: "forest",
    mapTransitionId: initialMapTransitionId,
    checkpointRequest: { id: "forest", token: 0 },
  };
}

function journeyReducer(state, event) {
  switch (event.type) {
    case "MODE_SET":
      return state.mode === event.mode ? state : { ...state, mode: event.mode };
    case "CHECKPOINT_REQUEST":
      return {
        ...state,
        checkpointRequest: {
          id: event.id,
          token: state.checkpointRequest.token + 1,
        },
      };
    case "MAP_REQUEST":
      return state.mapTransitionId
        ? state
        : { ...state, mapTransitionId: event.transitionId };
    case "MAP_ENTER":
      return {
        ...state,
        mode: event.nextMode,
        mapTransitionId: null,
      };
    default:
      return state;
  }
}

export function useJourneyDirector({ mapTransitions, initialMapTransitionId = null }) {
  const [state, dispatch] = useReducer(
    journeyReducer,
    { initialMapTransitionId },
    createInitialState,
  );

  const setMode = useCallback((mode) => {
    dispatch({ type: "MODE_SET", mode });
  }, []);

  const goToCheckpoint = useCallback((id) => {
    dispatch({ type: "CHECKPOINT_REQUEST", id });
  }, []);

  const requestMapTransition = useCallback((transitionId) => {
    if (!mapTransitions[transitionId]) return;
    dispatch({ type: "MAP_REQUEST", transitionId });
  }, [mapTransitions]);

  const enterNextChapter = useCallback(() => {
    const transition = mapTransitions[state.mapTransitionId];
    if (!transition) return;
    dispatch({ type: "MAP_ENTER", nextMode: transition.nextMode });
  }, [mapTransitions, state.mapTransitionId]);

  return {
    mode: state.mode,
    setMode,
    checkpointRequest: state.checkpointRequest,
    goToCheckpoint,
    mapTransition: state.mapTransitionId
      ? mapTransitions[state.mapTransitionId]
      : null,
    requestMapTransition,
    enterNextChapter,
    skipIntro: Boolean(initialMapTransitionId),
  };
}
