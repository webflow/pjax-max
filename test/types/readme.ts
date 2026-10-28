import { Core, Transition, type InContext, type OutContext } from '../../src/pjax-max.js';

type Data = { backgroundColor: string };

class Mask extends Transition<Data> {
  async out({ next }: OutContext<Data>) {
    const { data } = await next;
    // data.backgroundColor is a string
  }

  in({ from, data }: InContext<Data>) {
    from.remove();
    // data.from and data.to
  }
}

const core = new Core<Data>({ transitions: { default: Mask } });

core.addEventListener('NAVIGATE_END', e => e.detail.to.data.backgroundColor);
