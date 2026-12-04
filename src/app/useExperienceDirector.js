import { useCallback, useReducer } from "react";
import {
  createExperienceState,
  experienceReducer,
} from "./experienceMachine.js";

export function useExperienceDirector(initialRequest) {
  const [state, dispatch] = useReducer(
    experienceReducer,
    initialRequest,
    createExperienceState,
  );

  const completeRoomStory = useCallback((startSegment = "map") => {
    dispatch({ type: "ROOM_STORY_COMPLETED", startSegment });
  }, []);

  const completeBookIntro = useCallback(() => {
    dispatch({ type: "INTRO_COMPLETED" });
  }, []);

  const skipBookIntro = useCallback(() => {
    dispatch({ type: "INTRO_SKIPPED" });
  }, []);

  const openRoom = useCallback(() => {
    dispatch({ type: "ROOM_REQUESTED" });
  }, []);

  return {
    ...state,
    completeRoomStory,
    completeBookIntro,
    skipBookIntro,
    openRoom,
  };
}
