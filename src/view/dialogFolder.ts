import * as vscode from 'vscode';

// The folder in which the dialog of a cart opens: the folder stored, as the string of its uri, of the file that such a
// dialog gave last from any cart, where it is still a folder, and else the cart's folder (import fixes brief 1, m7 Call
// 8). A stored value that is no uri counts as a folder that is gone.
export async function dialogFolder(cart: vscode.Uri, stored: string | undefined): Promise<vscode.Uri> {
  const cartFolder = vscode.Uri.joinPath(cart, '..');
  if (stored === undefined) return cartFolder;
  try {
    const folder = vscode.Uri.parse(stored);
    return ((await vscode.workspace.fs.stat(folder)).type & vscode.FileType.Directory) !== 0 ? folder : cartFolder;
  } catch {
    return cartFolder;
  }
}
