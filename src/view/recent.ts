export class RecentCarts {
  private readonly paths: string[] = [];

  touch(fsPath: string): void {
    const at = this.paths.indexOf(fsPath);
    if (at >= 0) this.paths.splice(at, 1);
    this.paths.unshift(fsPath);
  }

  list(): readonly string[] {
    return [...this.paths];
  }
}
