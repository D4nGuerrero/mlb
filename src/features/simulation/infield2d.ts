import { armJoints, headCenter, type Pose } from './athlete.ts';
import { height, line, oval, width, type Context } from './ballpark.ts';
import { defenseFrame, stealFrame } from './defense.ts';
import { liveFrame } from './fielding.ts';
import { v, type V } from './diamond3d.ts';
import { basePlan, onBase, runnerPose, progress } from './baserunning.ts';
import type { Play } from './types';
import type { GroundPlay } from './infield.ts';
import { arrival, type Point } from './motion.ts';
import { firstBase, hitterMotion } from './runner.ts';
import { mitt, type Kit } from './uniform.ts';

// A fixed isometric view for browsers that cannot create a WebGL context.
// Share all poses, ball samples and calls with the broadcast.
export function drawInfield(
  c: Context,
  plan: GroundPlay | undefined,
  event: Play,
  t: number,
  left: boolean,
  offense: Kit,
  defense: Kit,
) {
  const action = plan ? defenseFrame(plan, t) : undefined;
  const field = event.fielding && liveFrame(event.fielding, t);
  const paths = basePlan(event);
  const batter = paths?.routes.find((r) => r.from === 0);
  const p = event.pitch;
  const runner = hitterMotion(
    p,
    (p ? arrival(p) : 0) + t,
    left,
    event.result === 'Sacrifice bunt',
    !!batter,
  ).pose;
  const bag = plan && t > plan.caught - 0.3;
  const center = field ? field.ball.clone().setY(0) : bag ? firstBase : v(0, 0, -67);
  const scale = field ? Math.min(11, 210 / (field.ball.y + 4)) : bag ? 34 : 5.24;
  const depth = bag ? 0.28 : 0.58;
  const project = (p: V): Point => [
    width / 2 + scale * (p.x - center.x),
    height * (bag ? 0.66 : 0.53) + scale * ((p.z - center.z) * depth - p.y),
  ];
  const disk = (p: V, r: number, color: string) =>
    oval(c, ...project(p), r * scale, r * scale * depth, color);
  const dirt = '#ae6745';
  const base = firstBase.x;
  const third = v(-base, 0, -base);
  const second = v(0, 0, -base * 2);
  c.fillStyle = '#48823d';
  c.fillRect(0, 0, width, height);
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  for (let i = -8; i <= 8; i += 2)
    line(c, project(v(i * 20, 0, 0)), project(v(i * 20 + 80, 0, -200)), scale * 15, '#548f43');
  for (const point of [firstBase, third]) {
    line(c, project(v()), project(point), scale * 8, dirt);
    line(c, project(point), project(second), scale * 12, dirt);
    disk(point, 12, dirt);
    line(c, project(v()), project(point.clone().multiplyScalar(2)), scale * 0.14, '#fffae4');
  }
  disk(second, 11, dirt);
  disk(v(), 12, dirt);
  disk(v(0, 0, -60.5), 9, dirt);
  for (const point of [v(), firstBase, second, third]) {
    c.save();
    c.translate(...project(point));
    c.scale(scale, depth * scale);
    c.rotate(Math.PI / 4);
    c.fillStyle = '#fffced';
    c.fillRect(-0.8, -0.8, 1.6, 1.6);
    c.restore();
  }
  const draw = (
    pose: Pose,
    shirt: string,
    pants: string,
    cap: string,
    glove: boolean,
    catcher = false,
  ) => {
    const limb = (a: V, b: V, size: number, color: string) =>
      line(c, project(a), project(b), scale * size, color);
    disk(pose.hip.clone().setY(0), 1.44, '#1c162644');
    for (let i = 0; i < 2; i++) {
      const foot = pose.feet[i];
      const knee = pose.hip.clone().lerp(foot, 0.51).lerp(pose.knees[i], 0.32);
      limb(pose.hip, knee, 0.55, pants);
      limb(knee, foot, 0.39, pants);
      limb(foot, foot.clone().add(v(0.33 * Math.sin(pose.shoes[i]), 0, 0)), 0.29, '#132233');
    }
    limb(pose.hip, pose.shoulders, 1.11, shirt);
    armJoints(pose).forEach(({ shoulder, elbow, hand }, i) => {
      limb(pose.shoulders, shoulder, 0.49, shirt);
      limb(shoulder, elbow, 0.39, shirt);
      limb(elbow, hand, 0.28, '#bf815b');
      if (glove && i === 1)
        mitt(
          c,
          project(hand),
          -(pose.gloveRoll ?? 0.24),
          scale / 60,
          catcher ? 'catcher' : 'infielder',
          pose.gloveClose,
        );
    });
    const head = headCenter(pose);
    oval(c, ...project(head), scale * 0.42, scale * 0.49, '#be7958');
    const top = head.clone().add(v(0, 0.29, 0));
    limb(top, top.clone().add(v(0.48 * Math.sin(pose.look), 0, 0)), 0.47, cap);
    oval(c, ...project(top), 0.47 * scale, 0.36 * scale, cap);
  };
  for (const route of paths?.routes ?? []) {
    if (route.from === 0) continue;
    if ((route.to === 4 || route.out) && progress(route, t).s > route.finish + 1.05) continue;
    draw(runnerPose(route, t), offense.jersey, offense.pants, offense.cap, false);
  }
  if (plan || batter)
    draw(
      batter && !plan ? onBase(runner, batter, t) : runner,
      offense.jersey,
      offense.pants,
      offense.cap,
      false,
    );
  if (paths?.focus?.steal && p) {
    const steal = stealFrame(paths.focus, p, left, t);
    for (const pose of [steal.catcher, steal.fielder])
      draw(pose, defense.jersey, defense.pants, defense.cap, true, pose === steal.catcher);
    oval(c, ...project(steal.ball), 4.7, 4.7, '#fffde5');
  }
  if (field) {
    for (const { pose, zone } of field.players)
      draw(pose, defense.jersey, defense.pants, defense.cap, true, zone === 7);
    if (field.umpire) draw(field.umpire, '#131d28', '#404954', '#14202d', false);
    oval(c, ...project(field.ball), 4.7, 4.7, '#fffde5');
  }
  if (action) {
    const { fielder, first, umpire, ball } = action;
    draw(fielder, defense.jersey, defense.pants, defense.cap, true);
    if (first) draw(first, defense.jersey, defense.pants, defense.cap, true);
    draw(umpire, '#131d28', '#404954', '#14202d', false);
    const radius = Math.max(4.7, scale * 0.16);
    oval(c, ...project(ball), radius + 1.4, radius + 1.4, '#482212');
    oval(c, ...project(ball), radius, radius, '#fffde5');
  }
  c.restore();
}
