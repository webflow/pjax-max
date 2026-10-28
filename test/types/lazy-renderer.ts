import { Renderer } from '../../src/pjax-max.js';

export default class About extends Renderer {
  onEnter() {
    this.view.querySelector('.team');
  }
}
