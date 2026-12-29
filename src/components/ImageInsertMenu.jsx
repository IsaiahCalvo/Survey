// One Image button (owner 2026-12-08: "We have camera. We have image. Those
// should probably be one button where you can either upload an image or take
// a photo."). The tool rows used to carry Image and Camera side by side; now
// Image opens this small menu: Upload image (the file picker, as Image always
// did) and Take photo (the camera, as Camera did). With the camera off
// ('image-camera') the button skips the menu and opens the file picker.
//
// The menu is the shared action menu (.hub-menu rows, MenuGlide strip) hung
// under its button by AnchoredPopover, so it flips above a button at the
// bottom of a phone screen and fades out like every other menu
// (--motion-menu-exit).
import { useCallback, useEffect, useRef, useState } from 'react';
import AnchoredPopover from './AnchoredPopover';
import Icon from '../Icons';
import MenuGlide from './MenuGlide.jsx';
import { exitMs } from '../utils/motion.js';
import { pickImageToInsert } from './InsertImage.jsx';
import { IMAGE_CAMERA_OPEN_EVENT } from './ImageCameraHost.jsx';
import { useBackLayer } from '../utils/backNavigation.js';

/** The menu's rows, in order. Pure, so tests can read it. */
export const IMAGE_MENU_ITEMS = Object.freeze([
  Object.freeze({ id: 'upload', label: 'Upload image', icon: 'upload' }),
  Object.freeze({ id: 'camera', label: 'Take photo', icon: 'camera' }),
]);

/** Run one of the menu's choices. */
export function runImageMenuChoice(id, win = typeof window !== 'undefined' ? window : null) {
  if (id === 'camera') {
    win?.dispatchEvent(new CustomEvent(IMAGE_CAMERA_OPEN_EVENT));
    return;
  }
  pickImageToInsert();
}

/**
 * The Image button's menu. `camera` = the camera is on ('image-camera');
 * without it `toggle` goes straight to the file picker.
 *   const imageMenu = useImageInsertMenu({ camera });
 *   <button onClick={imageMenu.toggle} aria-expanded={imageMenu.open} ...>
 *   {imageMenu.element}
 * `onBeforeOpen` runs before the menu or the picker opens (the rows close an
 * open Stamp or Signature card there).
 */
export function useImageInsertMenu({ camera = false, onBeforeOpen = null } = {}) {
  const [open, setOpen] = useState(false);
  useBackLayer(open, () => setOpen(false));
  const anchorRef = useRef(null);
  const menuRef = useRef(null);
  const getAnchor = useCallback(() => anchorRef.current, []);
  const [presence, setPresence] = useState('closed');
  if (open && presence !== 'open') setPresence('open');
  else if (!open && presence === 'open') setPresence(exitMs('menu') > 0 ? 'closing' : 'closed');
  useEffect(() => {
    if (presence !== 'closing') return undefined;
    const timer = setTimeout(() => setPresence('closed'), exitMs('menu'));
    return () => clearTimeout(timer);
  }, [presence]);
  const closing = !open && presence === 'closing';

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (anchorRef.current?.contains(event.target)) return;
      if (menuRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      anchorRef.current?.focus?.();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    menuRef.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const toggle = useCallback((event) => {
    event?.stopPropagation?.();
    onBeforeOpen?.();
    if (!camera) {
      pickImageToInsert();
      return;
    }
    anchorRef.current = event?.currentTarget || anchorRef.current;
    setOpen((value) => !value);
  }, [camera, onBeforeOpen]);

  const choose = (id) => {
    setOpen(false);
    runImageMenuChoice(id);
  };

  const element = (open || closing) ? (
    <AnchoredPopover getAnchor={getAnchor} gap={6}>
      <div
        ref={menuRef}
        role="menu"
        aria-label="Image"
        data-image-insert-menu="true"
        {...(closing ? { 'data-motion-state': 'closing', 'data-motion-kind': 'menu', 'aria-hidden': 'true', inert: true } : {})}
        className="hub-menu"
        style={{ position: 'absolute', top: '100%', left: '50%', marginTop: 6, minWidth: 180, transform: 'translate(-50%, 0)', '--menu-origin': 'top center' }}
      >
        <MenuGlide />
        {IMAGE_MENU_ITEMS.map((item, index) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            className="hub-menu__item"
            data-image-insert-choice={item.id}
            style={{ '--menu-row': index }}
            onClick={() => choose(item.id)}
          >
            <Icon name={item.icon} size={14} color="currentColor" />
            {item.label}
          </button>
        ))}
      </div>
    </AnchoredPopover>
  ) : null;

  return { open: camera && open, toggle, element, hasMenu: camera };
}
