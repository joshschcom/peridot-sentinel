import { validControlChallenge, type ControlScope } from "./runner-status.ts";

type ControlChallenge = {message:string;challengeId:string;expiresAt:string};
let approved: { challenge:ControlChallenge; scope:ControlScope; origin:string } | null = null;

/** Binds the wallet request to the exact monitoring control the owner is reviewing, in memory for one attempt. */
export async function withReviewedOwnerChallenge<T>(challenge:ControlChallenge,scope:ControlScope,origin:string,sign:()=>Promise<T>) {
  if (approved || !validControlChallenge(challenge,scope,origin,Date.now())) throw Error("The owner verification request is invalid or already open.");
  const reference = {challenge:{...challenge},scope:{...scope},origin};
  approved = reference;
  try {return await sign();} finally {if (approved === reference) approved = null;}
}

export function consumeReviewedOwnerChallenge(message:string,owner:string,origin:string) {
  const grant = approved;
  if (!grant || grant.origin !== origin || grant.scope.owner.toLowerCase() !== owner.toLowerCase() || grant.challenge.message !== message ||
      !validControlChallenge(grant.challenge,grant.scope,origin,Date.now())) return false;
  approved = null;
  return true;
}
