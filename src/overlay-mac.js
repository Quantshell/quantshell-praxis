// Runs in macOS's own script program, started by overlay.js:
//   osascript -l JavaScript overlay-mac.js FOLDER PARENT TIP
// It draws one small picture above the other windows and moves it. It ends when the folder or
// the parent program is gone. It asks for no permission: the place of a window is not private.
/* global ObjC, $ */

ObjC.import('Cocoa');
ObjC.import('CoreGraphics');
ObjC.bindFunction('kill', ['int', ['int', 'int']]);

const SIZE = 52; // points
const SECONDS = 0.38; // of one flight

function read(path) {
  const text = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null);
  return text.isNil() ? null : JSON.parse(text.js);
}

/** The place of one window on the screen, with y from the top, or null if it is not to be seen. */
function placeOf(number) {
  const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, 0))) || [];
  const found = list.find((item) => item.kCGWindowNumber === number);
  return found ? found.kCGWindowBounds : null;
}

// eslint-disable-next-line no-unused-vars
function run([folder, parent, tipText]) {
  const tip = SIZE * Number(tipText);
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory); // no icon in the Dock
  app.finishLaunching;

  const panel = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, SIZE, SIZE), $.NSWindowStyleMaskBorderless | $.NSWindowStyleMaskNonactivatingPanel, $.NSBackingStoreBuffered, false);
  panel.opaque = false;
  panel.backgroundColor = $.NSColor.clearColor;
  panel.hasShadow = false;
  panel.ignoresMouseEvents = true; // every click goes to what is below
  panel.hidesOnDeactivate = false;
  panel.level = $.NSStatusWindowLevel;
  panel.sharingType = $.NSWindowSharingNone; // the agent's pictures of the app stay without the bee
  panel.collectionBehavior = $.NSWindowCollectionBehaviorCanJoinAllSpaces | $.NSWindowCollectionBehaviorStationary | $.NSWindowCollectionBehaviorFullScreenAuxiliary | $.NSWindowCollectionBehaviorIgnoresCycle;
  const view = $.NSImageView.alloc.initWithFrame($.NSMakeRect(0, 0, SIZE, SIZE));
  view.imageScaling = $.NSImageScaleProportionallyUpOrDown;
  view.image = $.NSImage.alloc.initWithContentsOfFile(`${folder}/bee.svg`);
  panel.contentView = view;

  const calm = $.NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion;
  let state = null;
  let bounds = null;
  let now = null; // where the point of the bee is
  let from = null;
  let goal = null;
  let began = 0;
  let shown = false;
  let turn = 0;
  for (;;) {
    if (turn % 30 === 0 && $.kill(Number(parent), 0) !== 0) return;
    if (turn % 3 === 0) {
      state = read(`${folder}/state.json`);
      if (!state) return;
      bounds = state.window ? placeOf(state.window) : null;
    }
    turn += 1;
    if (!bounds) {
      if (shown) { panel.orderOut(null); shown = false; now = null; goal = null; }
    } else {
      // Until the place is known, the bee sits on the top edge of the window.
      const [x, y] = state.at || [0.5, 0];
      const next = [bounds.X + x * bounds.Width, bounds.Y + (state.at ? y * bounds.Height : 6)];
      if (!goal || Math.hypot(next[0] - goal[0], next[1] - goal[1]) > 0.5) { goal = next; from = now || next; began = Date.now(); }
      const part = calm ? 1 : Math.min(1, (Date.now() - began) / 1000 / SECONDS);
      const ease = part * part * (3 - 2 * part);
      now = [from[0] + (goal[0] - from[0]) * ease, from[1] + (goal[1] - from[1]) * ease];
      const top = $.NSScreen.screens.objectAtIndex(0).frame.size.height;
      panel.setFrameOrigin($.NSMakePoint(now[0] - tip, top - now[1] - SIZE + tip));
      if (!shown) { panel.orderFrontRegardless; shown = true; }
    }
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(goal && Date.now() - began < 500 ? 0.016 : 0.05));
  }
}
