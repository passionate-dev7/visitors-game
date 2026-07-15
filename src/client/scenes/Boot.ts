/**
 * VISITORS — Boot scene. Pixel-snapped camera, then hand off to Garden.
 */
import * as Phaser from "phaser";

export class Boot extends Phaser.Scene {
  constructor() {
    super("Boot");
  }

  create(): void {
    this.cameras.main.roundPixels = true;
    this.scene.start("Garden");
  }
}
