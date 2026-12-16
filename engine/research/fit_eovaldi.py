"""Rebuild the motion asset from manually marked Eovaldi clip frames.

Run with Python, NumPy and CPU PyTorch. No video or network access required.
Coordinates in feet, +z toward home, right-handed. The rear reference is
another delivery, so its lateral landmarks are soft constraints only.
"""
from pathlib import Path
import json
import numpy as np
import torch as th

ROOT = Path(__file__).absolute().parent
th.set_num_threads(1)
th.set_default_dtype(th.float64)
marks = np.loadtxt(ROOT / 'eovaldi.tsv')
frames = marks[:, 0]
origin = th.tensor(marks[:, 1:3])
observed = th.tensor(marks[:, 3:].reshape(-1, 10, 2))
scale, az, el = 37.3, 0.62, 0.082
projection = th.tensor([[np.sin(az), 0, np.cos(az)],
                        [-np.cos(az)*np.sin(el), -np.cos(el), np.sin(az)*np.sin(el)]])


def guide(*knots):
    return th.tensor(np.interp(frames, *zip(*knots)))


# Tampa Bay, 2023-10-04. Approximate horizontal centers at 266 px width.
# Pair events rather than frame rates: lift 2.2s, separation 2.5s, plant
# 2.9s, release ~3.1s, leg crossing ~3.35s and extension ~3.55s.
# Anchor to the pivot cleat before plant, then the planted stride cleat.
rear_marks = {
    0: [(0,123),(112,121),(212,117),(280,115),(332,121),(375,126),(400,130),(425,126),(472,112)],
    1: [(0,126),(112,126),(212,126),(280,129),(332,136),(375,130),(400,122),(425,111),(472,95)],
    2: [(212,111),(270,117),(310,122),(332,125),(356,153),(375,164),(400,119)],
    3: [(200,138),(255,126),(278,126),(310,145),(332,152),(356,140),(375,181),(400,92),(425,106)],
    4: [(220,145),(270,150),(305,157),(332,146),(375,105),(405,107),(450,87),(472,78)],
    5: [(0,141),(112,141),(185,140),(216,155),(266,174),(300,176),(332,151),(375,115),(408,101),(472,76)],
    6: [(112,123),(212,132),(280,144),(320,142),(375,135),(400,145),(425,162),(455,166),(472,162)],
    7: [(332,124),(375,114),(400,108),(422,126),(440,154),(455,189),(472,204)],
    8: [(0,133),(112,165),(186,154),(245,155),(295,151),(332,139),(375,126),(400,119),(472,123)],
    9: [(112,144),(180,144),(230,152),(265,150),(305,141),(332,135)],
}
rear_x = th.stack([guide(*marks) for marks in rear_marks.values()],1)
rear_weight = th.tensor([.9,1.,.45,.5,.45,1.,.8,1.3,.75,1.])[None,:]
rear_visible = th.tensor(np.stack([(frames>=m[0][0]) & (frames<=m[-1][0])
                                    for m in rear_marks.values()],axis=1))
rear_anchor = guide((0,122),(270,122),(332,128),(472,128))


def rear_loss(joints, indices):
    # The center-field view reverses X. Allow a few pixels of variation in
    # stance and camera pan, and limit the influence of different arm slots.
    projected = rear_anchor[:,None] - 29*joints[:,:,0]
    error = projected - rear_x[:,indices]
    robust = 2*12**2*((1+(error/12).square()).sqrt()-1)
    return (robust*rear_weight[:,indices]*rear_visible[:,indices]).sum()


# Angles in radians. Pelvis leads the shoulders into foot plant.
chest = guide((0,-1.56),(115,-1.69),(224,-1.67),(310,-1.68),(330,-1.4),
              (350,-0.83),(364,-0.38),(375,0.05),(394,0.69),(424,1.25),(472,1.12))
pelvis = guide((0,-1.48),(112,-1.78),(210,-1.56),(280,-1.22),(317,-0.55),
               (342,-0.21),(375,0.25),(424,0.72),(472,0.63))
hips = guide((0,-0.05),(110,0.03),(210,0.17),(325,0.02),(375,-0.16),(418,-0.24),(472,-0.04))
spine = guide((0,0),(112,0.08),(210,0.11),(310,0.07),(360,0.22),(375,0.38),(405,0.24),(472,0.38))
throw = guide((0,-0.91),(180,-0.87),(200,-0.84),(230,-0.52),(270,-0.55),(314,-1.69),
              (340,-2.03),(360,-2.02),(375,-1.91),(386,-1.28),(400,-0.42),
              (417,1.48),(430,1.46),(450,0.11),(472,-0.24))
elbow = guide((0,-0.26),(180,-0.28),(230,-0.36),(270,-0.46),(314,-0.82),
              (350,-1.09),(375,-1.27),(398,-0.62),(423,0.03),(472,-0.31))
glove = guide((0,-0.9),(180,-0.93),(216,-1.05),(264,-0.68),(305,-0.83),
              (332,-0.57),(357,0.43),(375,0.83),(400,0.98),(472,1.04))
off = guide((0,-0.42),(210,-0.34),(285,0.11),(323,0.12),(359,0.54),(394,1.18),(472,1.3))
trail_knee = guide((0,-0.1),(110,-0.04),(245,-0.99),(318,-0.59),(371,-0.53),(411,-0.65),
                   (442,-0.79),(472,-1.32))
trail = guide((0,0),(275,0),(325,-0.48),(375,-0.33),(408,-0.32),(438,-1.03),(472,-2.17))
stride_knee = guide((0,-0.11),(60,-1.05),(108,-1.15),(190,-1.43),(246,-0.68),
                    (313,0.18),(375,0.02),(472,-0.18))
stride = guide((0,-0.24),(108,-1.04),(190,-0.92),(246,-0.33),(310,-0.23),(472,-0.23))
prior = th.stack([hips,spine,elbow,throw,off,glove,trail_knee,trail,stride_knee,stride],1)
xy = (observed-origin[:,None])/scale
xy[:,1,1] += 0.68
z = (xy[:,:,0]-prior*np.sin(az))/np.cos(az)
y = (-xy[:,:,1]+(z*np.sin(az)-prior*np.cos(az))*np.sin(el))/np.cos(el)
points = th.stack([prior,y,z],2).requires_grad_()
angles = th.stack([chest,pelvis],1).requires_grad_()
step = th.tensor(np.diff(frames))[:,None,None]
shape = th.tensor([1.49,1.16,1.16,1.16,1.16,1.59,1.59,1.59,1.59])
importance = th.tensor([1,1,0.32,1,0.28,0.8,0.53,0.96,0.83,1.05])[None,:,None].expand_as(xy).clone()
importance[frames>=408,4:6] *= 0.12  # far glove disappears behind torso
importance[frames<180,2] *= 0.16
importance[frames<170,6] *= 0.3
importance[(frames>409)&(frames<432),3] *= 0.28
targets = observed.clone()
targets[frames==375,3,1] = 58
# The lead shoulder must not rise into the chin during the stride. Its
# silhouette is easiest to trace before the chest turns toward the plate.
lead_height = guide((0,65),(170,65),(212,96),(245,104),(280,102),(320,101),(332,107),(350,119))
rear_height = guide((0,64),(170,64),(212,96),(245,104),(280,102),(320,101),(332,107),(350,105))
unit = lambda x: th.nn.functional.normalize(x, dim=-1)


def smooth(a):
    # Penalize changes of velocity, accounting for nonuniform sampling.
    speed = a.diff(dim=0)/step
    residual = speed.diff(dim=0)*2/(step[1:]+step[:-1])
    interval = step[1:]+step[:-1]
    # Long gaps need stronger regularization to disambiguate a limb that
    # could point either way in depth. Allow faster motion at release.
    return (residual.square()*interval*(1 + (interval/10)**2)).sum()


def solve(report=False):
    p = points.clone()
    # Stationary contacts on the mound and its slope.
    p[frames<=270,7] = th.tensor([0.,0.245,0.])
    p[frames==0,9] = th.tensor([-0.24,0.24,0.83])
    p[frames>=332,9] = th.tensor([-0.23,-0.115,5.68])
    h,s,e,w,g,m,k,b,l,f = p.unbind(1)
    yaw,twist = angles.unbind(1)
    up = unit(s-h)
    # Shortest arc rotation from vertical to the spine, followed by local yaw.
    side = th.stack([yaw.cos(),yaw*0,-yaw.sin()],1)
    side = side - (side*up).sum(1,True)/(1+up[:,1:2])*(up+th.tensor([0.,1.,0.]))
    side *= 0.666
    waist = th.stack([twist.cos(),twist*0,-twist.sin()],1)*0.294
    seat = h+th.tensor([0.,-0.119,0.])
    bones = th.stack([s-h,e-s+side,w-e,g-s-side,m-g,k-seat+waist,b-k,l-seat-waist,f-l],1)
    joints = p.clone()
    joints[:,1] += up*0.36+th.tensor([0.,0.34,0.])
    screen = (joints@projection.T)*scale+origin[:,None]
    err = screen-targets
    if report:
        return p.detach(),err.detach(),bones.detach()
    loss = (err.square()*importance).sum()
    loss += .16*rear_loss(p, list(range(10)))
    for socket,height in [(s+side,lead_height),(s-side,rear_height)]:
        offset=(socket@projection[1])*scale+origin[:,1]-height
        loss += (0.65*offset[frames<=350].square()).sum()
    loss += 0.62*err[:,8].square().sum()
    loss += 0.62*err[:,6].square().sum()
    loss += 0.8*err[:,3].square().sum()
    loss += 0.35*err[:,0].square().sum()
    loss += 0.8*err[frames>=408,4].square().sum()
    loss += 0.45*err[frames>=408,5].square().sum()
    loss += 150000*(bones.norm(dim=2)-shape).square().sum()
    loss += 620*((yaw-chest).square()+(twist-pelvis).square()).sum()
    loss += 275*((p[:,:,0]-prior).square()*th.tensor([2,2,0.6,1,0.6,0.6,1,1,1,1])).sum()
    loss += 2450*(w[frames<=180]-m[frames<=180]-th.tensor([0.06,0.,-0.10])).square().sum()
    loss += 7500*(w[frames==375]-th.tensor([-1.89,4.82,5.95])).square().sum()
    loss += 6500*th.relu(0.21-p[frames<318,7,1]).square().sum()
    drag=th.tensor(np.clip((frames-295)/55,0,1))
    loss += 15000*th.relu(0.23+drag*0.33-b[:,1]).square().sum()
    loss += 6800*th.relu(0.22-0.13*th.relu(f[:,2]-3.24)-f[:,1]).square().sum()
    loss += 7000*th.relu(0.69-(m-h).norm(dim=1)).square().sum()
    loss += 7000*th.relu(0.68-(w-h).norm(dim=1)).square().sum()
    # Keep flexion stable when an arm straightens. Avoid a backwards knee.
    loss += 8800*th.relu(-0.025-(k-(seat-waist+b)*0.5)[:,2])[frames>310].square().sum()
    loss += 17000*smooth(th.cat([p,angles[:,:,None].expand(-1,-1,3)],1))
    loss += 11000*smooth(bones)
    return loss


solver = th.optim.LBFGS([points,angles],max_iter=450,history_size=30,line_search_fn='strong_wolfe')
def closure():
    solver.zero_grad()
    loss = solve()
    loss.backward()
    return loss


def refine_throw(pose, yaw):
    """Refit the throwing side without moving the other tracked joints.

    A single projection can put the forearm on either side of the elbow.
    Use the sleeve end, direction of travel and a soft flexion guide to
    discriminate between those solutions. Flexion is a prior, not a measurement.
    """
    samples = np.loadtxt(ROOT / 'throwing_arm.tsv')
    use = np.isin(frames, samples[:, 0])
    assert np.array_equal(frames[use], samples[:, 0])
    target = th.tensor(samples[:, 1:]).reshape(-1, 3, 2)
    body, top = pose[:, 0], pose[:, 1]
    up = unit(top-body)
    side = th.stack([yaw.cos(), yaw*0, -yaw.sin()], 1)
    side -= (side*up).sum(1,True)/(1+up[:,1:2])*(up+th.tensor([0.,1.,0.]))
    socket = top - side*.666
    old_e, old_h = pose[:, 2], pose[:, 3]
    upper, lower = old_e-socket, old_h-old_e
    # Initialize on the trailing side of the shoulder. In the camera
    # plane the sleeve briefly hides the elbow as the forearm comes up.
    eye = th.tensor([-np.cos(az)*np.cos(el), np.sin(el), np.sin(az)*np.cos(el)])
    def branch(vec, first, last):
        depth = (vec@eye)[:, None]
        reverse = (frames>=first)&(frames<=last)
        return vec - 2*th.relu(depth)*eye*th.tensor(reverse)[:,None]

    upper = branch(upper, 201, 344)
    lower = branch(lower, 340, 366)
    initial = th.stack([upper,lower,lower],1)
    directions = initial.clone().requires_grad_()
    bend = guide((0,104),(180,87),(212,34),(255,18),(270,24),(295,55),
                 (314,82),(332,95),(349,98),(360,87),(365,74),(371,44),
                 (375,22),(382,19),(391,24),(398,41),(408,93),(416,90),(472,99))
    active = th.tensor((frames>=200)&(frames<=408))
    fixed = ~active
    def evaluate():
        a, b, c = unit(directions).unbind(1)
        e = socket+shape[1]*a
        h = e+shape[2]*b
        w = h-.34*c
        joints = th.stack([e,h,w],1)
        pixels = (joints@projection.T)*scale+origin[:,None]
        err = pixels[use]-target
        flexion = (a*b).sum(1).clamp(-.99999,.99999).acos()
        cost = (err.square()*th.tensor([1.85,3.6,1.1])[None,:,None]).sum()
        cost += .09*rear_loss(joints[:,:2], [2,3])
        cost += 480*(flexion[active]-th.deg2rad(bend[active])).square().sum()
        cost += 2100*((e[fixed]-old_e[fixed]).square()+(h[fixed]-old_h[fixed]).square()).sum()
        cost += 48*(c-b).square().sum()
        cost += 8200*th.relu(.54-(c*b).sum(1)).square().sum()
        cost += 7400*(h[frames==375]-th.tensor([-1.88,4.82,5.95])).square().sum()
        # Discourage bringing the elbow across the chest during the load.
        cost += 850*th.relu(.16-(b@eye))[(frames>=210)&(frames<=320)].square().sum()
        # Favor a continuous lead with the elbow through forearm turnover.
        drive = pixels[(frames>=320)&(frames<=386),0,0]
        cost += 6*th.relu(.3-drive.diff()).square().sum()
        cost += 6500*smooth(e[:,None,:])
        cost += 45*(e[:,0]-old_e[:,0]).square().sum()
        cost += 640*th.relu(.72+(a*side).sum(1))[(frames>=235)&(frames<=344)].square().sum()
        cost += 115*(h[:,0]-old_h[:,0])[frames<255].square().sum()
        cost += 510*th.relu((h[:,0]-.15)[(frames>=305)&(frames<=356)]).square().sum()
        cost += 4000*smooth(joints) + 1250*smooth(unit(directions))
        return cost, joints, err, flexion, c

    opt = th.optim.LBFGS([directions],max_iter=350,history_size=35,line_search_fn='strong_wolfe')
    def closure():
        opt.zero_grad()
        loss = evaluate()[0]
        loss.backward()
        return loss
    opt.step(closure)
    with th.no_grad():
        _, joints, err, flexion, direction = evaluate()
        print('Elbow, grip, wrist RMS (px)',err.square().sum(2).mean(0).sqrt().numpy().round(2))
        pose[use,2:4] = joints[use,:2]
        return direction


if __name__ == '__main__':
    solver.step(closure)
    pose,error,bones = solve(True)
    print('Landmark RMSE at 480 pixels wide', error.square().sum(2).mean(0).sqrt().numpy().round(2))
    print('Maximum segment error (ft)',(bones.norm(dim=2)-shape).abs().max().item())
    fingers = refine_throw(pose, angles.detach()[:,0])
    values = th.cat([th.tensor(marks[:,:3]),angles.detach(),pose.flatten(1),fingers],1).numpy().round(4)
    output = ROOT.parents[1] / 'src/features/simulation/eovaldi.ts'
    with output.open('w', encoding='utf8') as out:
        out.write('// Generated by engine/research/fit_eovaldi.py. Frame, camera origin, torso and pelvis yaw,\n')
        out.write('// then XYZ triples for belt, shoulders, throwing elbow/hand, glove elbow/hand,\n')
        out.write('// rear knee/ankle and lead knee/ankle, then wrist-to-grip unit vector. Feet from the rubber, right-handed.\n')
        out.write(f'export const referenceCamera = {{ scale: {scale}, azimuth: {az}, elevation: {el} }};\n')
        out.write(f'export const segments = {{ spine: {shape[0]}, arm: {shape[1]}, leg: {shape[5]} }};\n')
        out.write('export const eovaldi = [\n')
        for row in values:
            out.write('  '+json.dumps(row.tolist(), separators=(', ', ': ')) + ',\n')
        out.write('];\n')
