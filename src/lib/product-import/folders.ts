import type { ArchiveFile } from './archive'
import { DEFECTS_FOLDER, nameKey, naturalCompare } from './names'

/**
 * Row folders of an archive (batch 26, ARCH §8). A row's «Папка з фото» names a
 * folder in the archive root; inside — photos with any names, the main one first
 * in natural order (1, 2, 10); an optional `дефекти` subfolder holds the defect
 * photos (Р33). A single wrapper folder in the root («Фото/1», «Фото/бампер»)
 * is looked through when no row folder is found at the root.
 */

export type RowFolder = {
  /** Folder name as written in the archive. */
  name: string
  /** Photos of the folder, natural order — the first is the main one. */
  photos: ArchiveFile[]
  /** Photos of the `дефекти` subfolder, natural order. */
  defects: ArchiveFile[]
  /** Other files deeper inside (ignored by the import, shown as a warning). */
  nested: string[]
}

export type FolderIndex = {
  /** By {@link nameKey} of the folder name. */
  folders: Map<string, RowFolder>
  /** The wrapper folder looked through, if any. */
  wrapper: string | null
  /** Files lying in the (effective) root, outside any folder. */
  rootFiles: string[]
  /** Folder names that differ only in case / spaces / Unicode form. */
  clashes: string[]
}

const byName = (a: ArchiveFile, b: ArchiveFile) =>
  naturalCompare(a.path.split('/').pop() ?? '', b.path.split('/').pop() ?? '')

function build(files: ArchiveFile[], strip: number): Omit<FolderIndex, 'wrapper'> {
  const folders = new Map<string, RowFolder>()
  const seenNames = new Map<string, Set<string>>()
  const rootFiles: string[] = []
  for (const f of files) {
    const seg = f.path.split('/').slice(strip)
    if (seg.length === 1) {
      rootFiles.push(f.path)
      continue
    }
    const key = nameKey(seg[0])
    let folder = folders.get(key)
    if (!folder) {
      folder = { name: seg[0], photos: [], defects: [], nested: [] }
      folders.set(key, folder)
    }
    const names = seenNames.get(key) ?? new Set<string>()
    names.add(seg[0])
    seenNames.set(key, names)
    if (seg.length === 2) folder.photos.push(f)
    else if (seg.length === 3 && nameKey(seg[1]) === DEFECTS_FOLDER) folder.defects.push(f)
    else folder.nested.push(f.path)
  }
  for (const folder of folders.values()) {
    folder.photos.sort(byName)
    folder.defects.sort(byName)
  }
  const clashes = [...seenNames.values()].filter((s) => s.size > 1).flatMap((s) => [...s])
  return { folders, rootFiles, clashes }
}

/**
 * Index the row folders of one archive. `wanted` — the «Папка з фото» values of
 * the table (when known): a single root folder is a wrapper only if its name
 * matches none of them (and it holds subfolders other than «дефекти»). Without `wanted`, only a
 * single root folder that holds subfolders and no photos of its own is.
 */
export function indexFolders(files: ArchiveFile[], wanted?: string[] | null): FolderIndex {
  const root = build(files, 0)
  const single = root.folders.size === 1 && root.rootFiles.length === 0
  if (!single) return { ...root, wrapper: null }
  const only = [...root.folders.values()][0]
  // A wrapper holds folders other than «дефекти» (a row folder may have that
  // subfolder — it never makes the folder a wrapper, owner 13.12).
  const holdsFolders = only.nested.length > 0
  const lookThrough = wanted
    ? holdsFolders && !wanted.some((w) => root.folders.has(nameKey(w)))
    : holdsFolders && only.photos.length === 0
  if (!lookThrough) return { ...root, wrapper: null }
  const inner = build(files, 1)
  return { ...inner, wrapper: only.name }
}

/** The folder of a row, by its «Папка з фото» value. */
export function findRowFolder(index: FolderIndex, folderName: string): RowFolder | null {
  const key = nameKey(folderName)
  return key ? (index.folders.get(key) ?? null) : null
}
