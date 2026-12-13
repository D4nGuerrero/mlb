// Feet in the renderer's frame. The pitcher-facing edge is z = 0 and
// positive z goes toward the backstop. MLB Official Rules, Appendix 2.
export const plateWidth = 17 / 12;
export const box = {
  inside: plateWidth / 2 + 6 / 12,
  width: 4,
  front: plateWidth / 2 - 3,
  back: plateWidth / 2 + 3,
};

// Stance estimates from the side reference, not rulebook distances.
// The six-foot box spans about 420 px along the pitch axis. The mitt is
// roughly one foot beyond the rear chalk, with the hips another 2.3 ft back.
export const pocketDepth = box.back + 0.92;
export const catcherDepth = pocketDepth + 2.3;
export const umpireDepth = catcherDepth + 2.38;
