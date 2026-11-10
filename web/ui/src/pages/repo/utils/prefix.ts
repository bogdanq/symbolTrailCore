export function inPrefix(id: string, prefix: string): boolean {
  if (prefix === "") {
    return true;
  }

  if (id === prefix) {
    return true;
  }

  return id.startsWith(`${prefix}/`);
}

export function parentDirectory(fileId: string): string {
  const index = fileId.lastIndexOf("/");

  if (index <= 0) {
    return "";
  }

  return fileId.slice(0, index);
}

export function neighborDirectory(prefix: string, target: string): string {
  const folders = target.split("/").slice(0, -1);
  const prefixParts = prefix === "" ? [] : prefix.split("/");
  let index = 0;

  while (
    index < folders.length &&
    index < prefixParts.length &&
    folders[index] === prefixParts[index]
  ) {
    index += 1;
  }

  if (index < folders.length) {
    const folder = folders[index];

    if (folder === undefined) {
      return folders.join("/");
    }

    return folders.slice(0, index + 1).join("/");
  }

  if (folders.length > 0) {
    return folders.join("/");
  }

  return target;
}

export function firstFolder(target: string): string {
  const slash = target.indexOf("/");

  if (slash <= 0) {
    return target;
  }

  return target.slice(0, slash);
}
