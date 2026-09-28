import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Feedback } from '../feedback/feedback';
import { Settings } from '../settings/settings';
import { APP_VERSION, CHANGELOG_URL } from '../../shared/version';

@Component({
  imports: [RouterLink, Feedback, Settings],
  selector: 'app-logo-app',
  styleUrl: './logo-app.scss',
  templateUrl: './logo-app.html',
})
export class LogoApp {
  protected readonly version = APP_VERSION;
  protected readonly changelog = CHANGELOG_URL;
}
