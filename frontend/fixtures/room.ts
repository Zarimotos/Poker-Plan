import type { RoomSnapshot } from "../src/api/collaboration/room";
import { hostProfile, sessionFixtures } from "./host";
import { tasks } from "./workflow";

const session = sessionFixtures.CREATED;
export const guestId = "98331427-e5c0-45a1-9ea1-a935d7f73936";
const roundId = "1d7837fb-40ed-4773-b972-12f055ab4d84";

export const preparingRoom: RoomSnapshot = {
  sessionId: session.id,
  sessionName: session.name,
  status: "CREATED",
  host: { id: hostProfile.id, displayName: hostProfile.displayName },
  role: "HOST",
  participantId: hostProfile.id,
  revision: 1,
  progress: { totalTasks: 0, estimatedTasks: 0 },
  currentTask: null,
  storyPointScale: [0, 0.5, 1, 2, 3, 5, 8],
  participants: [
    {
      id: hostProfile.id,
      displayName: hostProfile.displayName,
      role: "HOST",
      hasVoted: false,
    },
    { id: guestId, displayName: "Гость", role: "PARTICIPANT", hasVoted: false },
  ],
  round: null,
  lastCompletedRound: null,
  canOpenRound: false,
};

const first = tasks[0]!;
const second = tasks[1]!;
export const votingRoom: RoomSnapshot = {
  ...preparingRoom,
  revision: 4,
  status: "IN_PROGRESS",
  currentTask: { ...first, status: "ESTIMATING", finalStoryPoints: null },
  progress: { totalTasks: 2, estimatedTasks: 0 },
  round: {
    id: roundId,
    taskId: first.id,
    phase: "VOTING",
    ownVote: null,
    votes: null,
    statistics: null,
    finalStoryPoints: null,
  },
};

export const guestVotedRoom: RoomSnapshot = {
  ...votingRoom,
  revision: 5,
  participantId: guestId,
  role: "PARTICIPANT",
  participants: votingRoom.participants.map((person) => ({
    ...person,
    hasVoted: person.id === guestId,
  })),
  round: { ...votingRoom.round!, ownVote: 0 },
};

export const discussionRoom: RoomSnapshot = {
  ...guestVotedRoom,
  revision: 6,
  participantId: hostProfile.id,
  role: "HOST",
  round: {
    ...votingRoom.round!,
    phase: "REVEALED",
    ownVote: null,
    votes: [{ participantId: guestId, storyPoints: 0 }],
    statistics: { voteCount: 1, min: 0, max: 0, average: 0 },
  },
};

export const nextTaskRoom: RoomSnapshot = {
  ...discussionRoom,
  revision: 7,
  round: null,
  canOpenRound: true,
  progress: { totalTasks: 2, estimatedTasks: 1 },
  participants: discussionRoom.participants.map((person) => ({
    ...person,
    hasVoted: false,
  })),
  currentTask: { ...second, status: "ESTIMATING" },
  lastCompletedRound: {
    id: roundId,
    taskId: first.id,
    phase: "FINALIZED",
    finalStoryPoints: 8,
  },
};

export const completedRoom: RoomSnapshot = {
  ...nextTaskRoom,
  revision: 11,
  status: "COMPLETED",
  round: null,
  currentTask: null,
  progress: { totalTasks: 2, estimatedTasks: 2 },
  canOpenRound: false,
  lastCompletedRound: {
    id: "ac6e8fe9-862e-4d12-8d35-dc4e314e96f9",
    taskId: second.id,
    phase: "FINALIZED",
    finalStoryPoints: 0,
  },
};
