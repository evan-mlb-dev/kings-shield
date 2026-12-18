import { Component, ElementRef, input, viewChild } from '@angular/core';

/** "Where is my .sav?": where each emulator keeps the save of the game */
@Component({
  selector: 'app-save-help',
  templateUrl: './save-help.html',
  styleUrl: './save-help.scss',
})
export class SaveHelp {
  /** A round "?" button, or a text link */
  readonly variant = input<'icon' | 'link'>('icon');

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected open(): void {
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  /** A tap outside the box closes it */
  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) {
      this.close();
    }
  }
}
