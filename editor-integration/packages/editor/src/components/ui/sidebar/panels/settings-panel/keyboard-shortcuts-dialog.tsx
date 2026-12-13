import { Keyboard } from 'lucide-react'
import { Button } from './../../../../../components/ui/primitives/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './../../../../../components/ui/primitives/dialog'
import {
  ShortcutToken,
  shortcutDisplayValue,
} from './../../../../../components/ui/primitives/shortcut-token'
import { useI18n } from '../../../../../i18n'

type Shortcut = {
  keys: string[]
  action: string
  note?: string
}

type ShortcutCategory = {
  title: string
  shortcuts: Shortcut[]
}

const SHORTCUT_CATEGORIES: ShortcutCategory[] = [
  {
    title: 'Editor Navigation',
    shortcuts: [
      { keys: ['1'], action: 'Switch to Site phase' },
      { keys: ['2'], action: 'Switch to Structure phase' },
      { keys: ['3'], action: 'Switch to Furnish phase' },
      { keys: ['F'], action: 'Switch to Furnish layer' },
      { keys: ['Z'], action: 'Switch to Zones layer' },
      {
        keys: ['Cmd/Ctrl', 'Arrow Up'],
        action: 'Select next level in the active building',
      },
      {
        keys: ['Cmd/Ctrl', 'Arrow Down'],
        action: 'Select previous level in the active building',
      },
      { keys: ['Cmd/Ctrl', 'B'], action: 'Toggle sidebar' },
    ],
  },
  {
    title: 'Modes & History',
    shortcuts: [
      { keys: ['V'], action: 'Move view' },
      { keys: ['A'], action: 'Switch to Select mode' },
      { keys: ['B'], action: 'Switch to Build mode' },
      { keys: ['M'], action: 'Activate the last measurement tool' },
      { keys: ['X'], action: 'Switch to Delete mode' },
      {
        keys: ['Esc'],
        action: 'Cancel the active tool and return to Select mode',
        note: 'Mid-draw it cancels only the chain in progress and keeps the tool armed; press it again to leave the tool.',
      },
      { keys: ['Delete / Backspace'], action: 'Delete selected objects' },
      { keys: ['Cmd/Ctrl', 'Z'], action: 'Undo' },
      { keys: ['Cmd/Ctrl', 'Shift', 'Z'], action: 'Redo' },
      { keys: ['Cmd/Ctrl', 'S'], action: 'Save' },
    ],
  },
  {
    title: 'Selection',
    shortcuts: [
      {
        keys: ['Cmd/Ctrl', 'C'],
        action: 'Copy the selected objects',
        note: 'The copied selection can be pasted into another level, project, or browser tab.',
      },
      {
        keys: ['Cmd/Ctrl', 'X'],
        action: 'Cut the selected objects',
        note: 'Copies the selection to the clipboard, then removes it from this scene.',
      },
      {
        keys: ['Cmd/Ctrl', 'V'],
        action: 'Paste and place copied objects',
        note: 'Carries a preview under the cursor. Click to place it, or press Escape to cancel.',
      },
      {
        keys: ['Cmd/Ctrl', 'Left click'],
        action: 'Add or remove an object from multi-selection',
        note: 'Works in Select mode on the 3D canvas, the 2D floor plan, and the scene graph.',
      },
      {
        keys: ['Shift', 'Left click'],
        action: 'Add or remove an object from canvas multi-selection',
        note: 'In the scene graph, Shift-click selects the visible range like a file browser.',
      },
      {
        keys: ['Left click'],
        action: 'Move the whole multi-selection',
        note: 'With 2+ objects selected, in 2D and 3D alike: drag the selection (or its dashed box) to slide it; click it to pick it up and place with the next click.',
      },
      {
        keys: ['R', 'T'],
        action: 'Rotate a multi-selection ±45° around its center',
        note: 'Also works mid-move while carrying the selection.',
      },
      {
        keys: ['Cmd/Ctrl', 'G'],
        action: 'Group the multi-selection (session only)',
        note: 'Editor-only. Plain click a member later to reselect the whole group. Not saved with the project.',
      },
      {
        keys: ['Cmd/Ctrl', 'Shift', 'G'],
        action: 'Ungroup the session selection',
        note: 'Keeps the current selection; only dissolves the session group.',
      },
      {
        keys: ['Esc'],
        action: 'Clear the selection',
        note: 'Clicking empty space does the same.',
      },
    ],
  },
  {
    title: 'Direct Manipulation',
    shortcuts: [
      {
        keys: ['Cmd/Ctrl', 'Left click'],
        action: 'Move the selected movable object under the cursor',
        note: 'Drag in Select mode with a single object selected. Guided snapping and guides are enabled by default.',
      },
      {
        keys: ['Cmd/Ctrl', 'Right click'],
        action: 'Rotate the selected object under the cursor',
        note: 'Drag left or right in Select mode with a single object selected. Rotation snaps to 15° increments by default.',
      },
      {
        keys: ['Cmd/Ctrl', 'Shift', 'Right click'],
        action: 'Rotate freely',
        note: 'Hold Shift during the drag to bypass the 15° rotation increment.',
      },
    ],
  },
  {
    title: 'Drawing Tools',
    shortcuts: [
      // Shift and Ctrl each mean one thing held and another tapped, and only
      // the hold was documented — which read as the taps not existing. Both
      // taps are listed first because they are the ones nobody discovers.
      {
        keys: ['Shift'],
        action: 'Cycle the snapping mode',
        note: 'Tap and release without pressing anything else, while a drawing or move gesture is available.',
      },
      {
        keys: ['Cmd/Ctrl'],
        action: 'Cycle the grid step: 0.5 m → 0.25 m → 0.1 m → 0.05 m',
        note: 'Tap and release on its own. Use it when the default half-metre grid is too coarse — placing a window, for instance.',
      },
      {
        keys: ['Shift'],
        action: 'Bypass guided snapping and angle constraints',
        note: 'Hold during the active gesture. Passive guide or measurement feedback may stay visible.',
      },
      {
        keys: ['Shift'],
        action: 'Rotate freely, bypassing the default 15° rotation snap',
        note: 'Hold while dragging a rotate handle or direct-rotation gesture.',
      },
    ],
  },
  {
    title: 'Item Placement',
    shortcuts: [
      {
        keys: ['R', 'T'],
        action: 'Rotate item; with a door selected, R toggles open/closed and T closes',
      },
      {
        keys: ['E'],
        action:
          'Operate the selected node — doors, windows, and cabinet doors/drawers animate open/closed',
      },
      {
        keys: ['Shift'],
        action: 'Temporarily bypass placement validation constraints',
        note: 'Hold while placing.',
      },
    ],
  },
  {
    title: 'Camera',
    shortcuts: [
      {
        keys: ['↑ / ↓ / ← / →'],
        action: 'Move in first-person mode',
        note: '↑↓←→ movement is available in first-person mode. In editing mode, A selects models.',
      },
      {
        keys: ['Middle click'],
        action: 'Pan camera',
        note: 'Drag with the middle mouse button, or hold Space while dragging with the left mouse button.',
      },
      {
        keys: ['Right click'],
        action: 'Orbit camera',
        note: 'Right-drag from a surface to orbit around that point.',
      },
    ],
  },
]

function ShortcutKeys({ keys }: { keys: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {keys.map((key, index) => (
        <div className="flex items-center gap-1" key={`${key}-${index}`}>
          {index > 0 ? <span className="text-[10px] text-muted-foreground">+</span> : null}
          <ShortcutToken displayValue={shortcutDisplayValue(key)} value={key} />
        </div>
      ))}
    </div>
  )
}

export function KeyboardShortcutsDialog() {
  const { t, label: tr } = useI18n()
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button className="w-full justify-start gap-2" variant="outline">
          <Keyboard className="size-4" />
          {t('Keyboard Shortcuts')}
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="flex max-h-[85vh] flex-col overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="shrink-0 border-b px-6 py-4">
          <DialogTitle>{t('Keyboard Shortcuts')}</DialogTitle>

        </DialogHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-4">
          {SHORTCUT_CATEGORIES.map((category) => (
            <section className="space-y-2" key={tr(category.title)}>
              <h3 className="font-medium text-sm">{tr(category.title)}</h3>
              <div className="overflow-hidden rounded-md border border-border/80">
                {category.shortcuts.map((shortcut, index) => (
                  <div
                    className="grid grid-cols-[minmax(130px,220px)_1fr] gap-3 px-3 py-2"
                    key={`${tr(category.title)}-${tr(shortcut.action)}`}
                  >
                    <ShortcutKeys keys={shortcut.keys} />
                    <div>
                      <p className="text-sm">{tr(shortcut.action)}</p>
                      {shortcut.note ? (
                        <p className="text-muted-foreground text-xs">{tr(shortcut.note)}</p>
                      ) : null}
                    </div>
                    {index < category.shortcuts.length - 1 ? (
                      <div className="col-span-2 border-border/60 border-b" />
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
