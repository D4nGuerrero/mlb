import type { Team } from './types';

const blue = '#004282', red = '#ce1141', white = '#ffffff', gray = '#adb5b6';
const light = { cap: blue, ink: '#003278', edge: white, outline: red };
const kits = {
  'tex-home-alt': { jersey: blue, pants: white, cap: blue, ink: white, edge: blue, outline: red },
  'tex-home-alt-2': { ...light, jersey: white, pants: white },
  'tex-home-alt-3': { jersey: red, pants: white, cap: red, ink: white, edge: red, outline: blue },
  'tex-road': { ...light, jersey: gray, pants: gray },
};

export function rangersKit(team: Team) {
  const key = team.uniform;
  return team.code === 'TEX' && key && key in kits ? kits[key as keyof typeof kits] : undefined;
}
export type RangersKit = (typeof kits)[keyof typeof kits];

// Letter contours follow the arch in the supplied jersey artwork.
export function texasChest(c: CanvasRenderingContext2D, kit: RangersKit) {
  const letters = new Path2D([
    'M57 256 L176 216 190 259 169 251 143 260 159 307 176 316 168 330 190 387 207 401 156 419 159 397 138 341 121 333 128 317 109 272 82 282 72 303 Z',
    'M227 197 L321 175 331 215 310 205 263 215 273 265 320 255 328 293 280 283 295 354 341 343 358 323 368 363 269 383 275 357 261 297 247 284 254 266 240 211 Z',
    'M397 162 L446 161 446 183 467 220 490 181 490 160 538 160 483 244 494 258 486 271 537 354 487 351 487 333 465 294 442 333 442 352 392 354 446 272 436 258 444 244 Z',
    'M623 230 L660 210 668 267 680 284 673 300 695 389 644 377 654 358 650 332 607 322 590 350 593 368 545 359 595 285 594 259 608 250 Z M616 297 L646 304 640 253 Z',
    'M855 263 L831 274 C826 229 785 236 786 269 C787 292 810 302 831 333 C871 405 765 454 727 370 L751 357 C761 397 803 393 800 359 C798 339 783 327 761 299 C721 235 824 179 855 263 Z',
  ].join(' '));
  c.save();
  c.translate(1, 23);
  c.scale(0.28, 0.32);
  c.lineJoin = 'miter';
  c.strokeStyle = kit.outline;
  c.lineWidth = 26;
  c.stroke(letters);
  c.strokeStyle = kit.edge;
  c.lineWidth = 13;
  c.stroke(letters);
  c.fillStyle = kit.ink;
  c.fill(letters, 'evenodd');
  c.restore();
}
