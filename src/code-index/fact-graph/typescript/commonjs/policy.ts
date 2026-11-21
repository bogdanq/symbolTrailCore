import { CommonJsBase, pathKey, type CommonJsPath } from "./model.ts";

/** Получатель, запись слота и чтение значения сохраняют разные роли. */
export function commonJsPathAllowed(
  path: CommonJsPath,
  writes: ReadonlySet<string>,
  writing: boolean,
): boolean {
  if (writing || path.unstable || path.base === CommonJsBase.ModuleObject)
    return false;

  const moduleWrites = writes.has(
    pathKey({ base: CommonJsBase.ModuleExports, members: [] }),
  );

  const exportsWrites = writes.has(
    pathKey({ base: CommonJsBase.Exports, members: [] }),
  );

  if (writes.has(pathKey({ base: CommonJsBase.ModuleObject, members: [] })))
    return false;

  if (path.base === CommonJsBase.ModuleExports && moduleWrites) {
    // После module.exports = value старый exports остаётся отдельным объектом.
    if (
      path.members.length &&
      writes.has(pathKey({ base: CommonJsBase.Exports, members: path.members }))
    )
      return false;
  }

  if (
    path.base === CommonJsBase.Exports &&
    !path.members.length &&
    !exportsWrites
  )
    return false;

  return true;
}
