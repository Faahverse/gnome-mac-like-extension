// GNOME places the menus of Quick Settings items (Wi-Fi, Bluetooth and so
// on) in an overlay that follows the grid of items. It works out where the
// grid is with the actors' transforms, so if the panel is still scaling or
// sliding in when that happens (our open animation), the overlay ends up a
// few pixels off and the menus stick out past the panel's edge. This works it
// out again from the layout alone, which the animation never touches.

import Clutter from 'gi://Clutter';

/**
 * Lines GNOME's menu overlay up with the Quick Settings grid.
 *
 * @param {object} menu - the Quick Settings menu
 */
export function syncQuickSettingsOverlay(menu) {
    const overlay = menu?._overlay;
    const grid = menu?._grid;
    const pointer = menu?._boxPointer;
    if (!overlay || !grid || !pointer || !grid.has_allocation())
        return;

    let x = 0;
    let y = 0;
    let actor = grid;
    for (; actor && actor !== pointer; actor = actor.get_parent()) {
        x += actor.x;
        y += actor.y;
    }
    if (actor !== pointer)
        return;

    for (const constraint of overlay.get_constraints()) {
        if (!(constraint instanceof Clutter.BindConstraint) || constraint.source !== pointer)
            continue;
        switch (constraint.coordinate) {
        case Clutter.BindCoordinate.X:
            constraint.offset = x;
            break;
        case Clutter.BindCoordinate.Y:
            constraint.offset = y;
            break;
        case Clutter.BindCoordinate.WIDTH:
            // GNOME 46 makes the overlay as wide as the whole panel; later
            // versions bind it to the grid, which is what we want too.
            constraint.offset = grid.width - pointer.width;
            break;
        }
    }
}
