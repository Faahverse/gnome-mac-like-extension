// A layout for the Quick Settings grid that arranges GNOME's items like the
// Control Center in macOS Big Sur to Sequoia:
//
//   ┌──────────────┐ ┌──────────────┐
//   │ (•) Wi-Fi    │ │ (•) Focus    │   connectivity card, and beside it one
//   │ (•) Bluetooth│ ├──────┐┌──────┤   wide tile with two small tiles under
//   │ (•) Airplane │ │  (•) ││  (•) │   it
//   └──────────────┘ └──────┘└──────┘
//   ┌──┐┌──┐┌──┐┌──┐                     other toggles, four to a row
//   └──┘└──┘└──┘└──┘
//   ┌────────────────────────────────┐
//   │ Display                        │   each slider in a module of its own,
//   │ ━━━━━━━━━━━━━━━━━━━━━          │   with a title
//   └────────────────────────────────┘
//   anything else, full width (the system row last)
//
// The items stay direct children of the grid, so GNOME's own menus, focus
// handling and other extensions keep working. The feature tells the layout
// which part each child goes in; the cards and titles are extra children
// that the feature adds and the layout places behind the items.
//
// As in GNOME's layout, when an item's menu is open, everything under that
// item moves down to make room for the menu.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';

export const Role = {
    CONNECTIVITY: 'connectivity',
    WIDE: 'wide',
    SIDE: 'side',
    TILE: 'tile',
    SLIDER: 'slider',
    FULL: 'full',
    // Decorations added by the feature.
    CARD: 'card',
    SLIDER_CARD: 'slider-card',
    SLIDER_TITLE: 'slider-title',
};

const CARD_PADDING = 8;

// GNOME sets a column span on every item it adds, so the layout has to
// accept that child property too.
const MacControlCenterLayoutMeta = GObject.registerClass({
    GTypeName: 'MacLikeShellControlCenterLayoutMeta',
    Properties: {
        'column-span': GObject.ParamSpec.int(
            'column-span', null, null,
            GObject.ParamFlags.READWRITE,
            1, 1000, 1),
    },
}, class MacControlCenterLayoutMeta extends Clutter.LayoutMeta {});
const TILES_PER_ROW = 4;

export const MacControlCenterLayout = GObject.registerClass({
    GTypeName: 'MacLikeShellControlCenterLayout',
}, class MacControlCenterLayout extends Clutter.LayoutManager {
    /**
     * @param {Clutter.Actor} overlay - GNOME's stand-in for the open menu
     * @param {number} rowSpacing - gap between rows
     * @param {number} columnSpacing - gap between columns
     */
    _init(overlay, rowSpacing, columnSpacing) {
        super._init();
        this._overlay = overlay;
        this.rowSpacing = rowSpacing;
        this.columnSpacing = columnSpacing;
        /** @type {Map<Clutter.Actor, string>} */
        this.roles = new Map();
        /** decoration actor -> the item it belongs to */
        this.owners = new Map();
    }

    vfunc_get_child_meta_type() {
        return MacControlCenterLayoutMeta.$gtype;
    }

    _childrenWithRole(container, role) {
        return [...container].filter(c =>
            c.visible && c !== this._overlay && this._roleOf(c) === role);
    }

    _roleOf(child) {
        return this.roles.get(child) ?? Role.FULL;
    }

    _width(container) {
        // As wide as two GNOME tiles side by side.
        let [min, nat] = [0, 0];
        for (const child of container) {
            if (child === this._overlay || !child.visible)
                continue;
            const role = this._roleOf(child);
            if (role === Role.CARD || role === Role.SLIDER_CARD ||
                role === Role.SLIDER_TITLE || role === Role.TILE || role === Role.SIDE)
                continue;
            const [cMin, cNat] = child.get_preferred_width(-1);
            if (role === Role.CONNECTIVITY || role === Role.WIDE) {
                min = Math.max(min, 2 * (cMin + CARD_PADDING * 2) + this.columnSpacing);
                nat = Math.max(nat, 2 * cNat + this.columnSpacing);
            } else {
                min = Math.max(min, cMin);
                nat = Math.max(nat, cNat);
            }
        }
        return [min, Math.max(min, nat)];
    }

    vfunc_get_preferred_width(container, _forHeight) {
        return this._width(container);
    }

    vfunc_get_preferred_height(container, forWidth) {
        if (forWidth < 0)
            forWidth = this._width(container)[1];
        const {height} = this._compute(container, forWidth, false);
        const [, overlayHeight] = this._overlay.get_preferred_height(forWidth);
        return [height + overlayHeight, height + overlayHeight];
    }

    vfunc_allocate(container, box) {
        const width = box.get_width();
        const [, overlayHeight] = this._overlay.get_preferred_height(width);
        this._overlay.allocate_available_size(0, 0, width, overlayHeight);

        const {boxes} = this._compute(container, width, true);

        // Make room under the item whose menu is open.
        const open = [...boxes.keys()].find(c => c.menu?.actor?.visible);
        if (open && overlayHeight > 0) {
            const cut = boxes.get(open).y2;
            for (const [child, b] of boxes) {
                if (b.y1 >= cut - 0.5) {
                    b.y1 += overlayHeight;
                    b.y2 += overlayHeight;
                } else if (b.y2 > cut && this._isCard(child)) {
                    b.y2 += overlayHeight;
                }
            }
        }

        const isRtl = container.text_direction === Clutter.TextDirection.RTL;
        const childBox = new Clutter.ActorBox();
        for (const [child, b] of boxes) {
            let x = box.x1 + b.x1;
            if (isRtl)
                x = box.x1 + width - b.x2;
            childBox.set_origin(x, box.y1 + b.y1);
            childBox.set_size(b.x2 - b.x1, b.y2 - b.y1);
            child.allocate(childBox);
        }
        // Children with no place (hidden decorations) get an empty box.
        for (const child of container) {
            if (child !== this._overlay && !boxes.has(child) && child.visible)
                child.allocate(new Clutter.ActorBox());
        }
    }

    _isCard(child) {
        const role = this._roleOf(child);
        return role === Role.CARD || role === Role.SLIDER_CARD;
    }

    /**
     * Works out where every child goes for a given width.
     *
     * @param {Clutter.Actor} container - the grid
     * @param {number} width - width to lay out in
     * @param {boolean} wantBoxes - whether to return the boxes too
     * @returns {{height: number, boxes: Map}}
     */
    _compute(container, width, wantBoxes) {
        const boxes = new Map();
        const put = (child, x1, y1, w, h) => {
            if (wantBoxes)
                boxes.set(child, {x1, y1, x2: x1 + Math.max(0, w), y2: y1 + Math.max(0, h)});
        };
        const pref = (child, w) => child.get_preferred_height(w)[1];
        const gap = this.columnSpacing;
        const rowGap = this.rowSpacing;
        const colWidth = Math.floor((width - gap) / 2);
        let y = 0;
        let first = true;
        const nextBlock = () => {
            if (!first)
                y += rowGap;
            first = false;
        };

        // --- the top block: connectivity card, and tiles beside it ---
        const connectivity = this._childrenWithRole(container, Role.CONNECTIVITY);
        const wide = this._childrenWithRole(container, Role.WIDE);
        const side = this._childrenWithRole(container, Role.SIDE);
        const card = [...container].find(c => this._roleOf(c) === Role.CARD);
        if (connectivity.length) {
            nextBlock();
            const beside = wide.length + side.length > 0;
            const cardWidth = beside ? colWidth : width;
            const inner = cardWidth - 2 * CARD_PADDING;
            const rowHeights = connectivity.map(c => pref(c, inner));
            const rowsHeight = rowHeights.reduce((a, b) => a + b, 0);
            let leftHeight = rowsHeight + 2 * CARD_PADDING;

            // The column beside the card.
            const rightX = colWidth + gap;
            const sideWidth = Math.floor((colWidth - gap) / 2);
            const sideHeight = side.length
                ? Math.max(sideWidth * 0.82, ...side.map(c => pref(c, sideWidth)))
                : 0;
            let wideHeight = wide.length ? pref(wide[0], colWidth) : 0;
            let rightHeight = wideHeight + (side.length ? sideHeight + (wide.length ? rowGap : 0) : 0);

            const blockHeight = Math.max(leftHeight, rightHeight);
            // Stretch the shorter column to line up, as macOS does.
            if (wide.length && rightHeight < blockHeight) {
                wideHeight += blockHeight - rightHeight;
                rightHeight = blockHeight;
            }
            leftHeight = blockHeight;

            if (card)
                put(card, 0, y, cardWidth, leftHeight);
            const extra = connectivity.length > 1
                ? (leftHeight - 2 * CARD_PADDING - rowsHeight) / (connectivity.length - 1)
                : 0;
            let rowY = y + CARD_PADDING;
            connectivity.forEach((c, i) => {
                put(c, CARD_PADDING, rowY, inner, rowHeights[i]);
                rowY += rowHeights[i] + extra;
            });

            let ry = y;
            if (wide.length) {
                put(wide[0], rightX, ry, colWidth, wideHeight);
                ry += wideHeight + rowGap;
            }
            side.forEach((c, i) => put(c, rightX + i * (sideWidth + gap), ry, sideWidth, sideHeight));
            y += blockHeight;
        } else if (card) {
            put(card, 0, 0, 0, 0);
        }

        // --- small tiles, four to a row (and the side tiles when there is
        // no connectivity card to stand beside) ---
        const tiles = [
            ...(connectivity.length ? [] : [...wide, ...side]),
            ...this._childrenWithRole(container, Role.TILE),
        ];
        const tileWidth = Math.floor((width - gap * (TILES_PER_ROW - 1)) / TILES_PER_ROW);
        for (let i = 0; i < tiles.length; i += TILES_PER_ROW) {
            const row = tiles.slice(i, i + TILES_PER_ROW);
            const h = Math.max(tileWidth * 0.82, ...row.map(c => pref(c, tileWidth)));
            nextBlock();
            row.forEach((c, j) => put(c, j * (tileWidth + gap), y, tileWidth, h));
            y += h;
        }

        // --- sliders, each in a module with its title ---
        const decorations = new Map();
        for (const child of container) {
            const role = this._roleOf(child);
            if (role === Role.SLIDER_CARD || role === Role.SLIDER_TITLE) {
                const owner = this.owners.get(child);
                if (!decorations.has(owner))
                    decorations.set(owner, {});
                decorations.get(owner)[role] = child;
            }
        }
        for (const slider of this._childrenWithRole(container, Role.SLIDER)) {
            nextBlock();
            const {[Role.SLIDER_CARD]: bg, [Role.SLIDER_TITLE]: title} =
                decorations.get(slider) ?? {};
            const inner = width - 2 * CARD_PADDING;
            let innerY = y + CARD_PADDING;
            if (title?.visible) {
                const th = pref(title, inner);
                put(title, CARD_PADDING + 4, innerY, inner - 4, th);
                innerY += th + 2;
            }
            const sh = pref(slider, inner);
            put(slider, CARD_PADDING, innerY, inner, sh);
            const h = innerY + sh + CARD_PADDING - y;
            if (bg)
                put(bg, 0, y, width, h);
            y += h;
        }
        // Decorations of sliders that are hidden.
        for (const [owner, parts] of decorations) {
            if (!owner?.visible || owner.get_parent() !== container) {
                for (const part of Object.values(parts))
                    put(part, 0, 0, 0, 0);
            }
        }

        // --- everything else, full width ---
        for (const child of this._childrenWithRole(container, Role.FULL)) {
            nextBlock();
            const h = pref(child, width);
            put(child, 0, y, width, h);
            y += h;
        }

        return {height: y, boxes};
    }
});
