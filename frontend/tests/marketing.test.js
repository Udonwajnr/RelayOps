import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { existsSync } from 'node:fs';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import HomePage from '@/app/(marketing)/page';
import * as scenes from '@/features/marketing/art/scenes';
import { BranchDemo } from '@/features/marketing/demos/branch-demo';
import { Globe } from '@/features/marketing/demos/globe';
import { frameOf, PLACES, RADIUS } from '@/features/marketing/demos/globe-model';
import { DEFINITION } from '@/features/marketing/demos/developer-examples';
import { HERO_STEPS, HeroRun } from '@/features/marketing/demos/hero-run';
import { MonitorDemo } from '@/features/marketing/demos/monitor-demo';
import { CONCURRENCY, createQueue, isIdle, reduceQueue } from '@/features/marketing/demos/queue-model';
import { SiteHeader } from '@/features/marketing/site-header';
import { checkStep } from '@/features/workflow-editor/model/definition-schema';

const run = (queue, count) => Array.from({ length: count }).reduce((state) => reduceQueue(state, 'tick'), queue);
const count = (queue, state) => queue.jobs.filter((job) => job.state === state).length;

describe('home page', () => {
  test('has one main heading, named sections and working links', () => {
    render(<HomePage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Automate the work between your APIs.');
    for (const section of document.querySelectorAll('section[aria-labelledby]')) {
      expect(document.getElementById(section.getAttribute('aria-labelledby'))).not.toBeNull();
    }
    for (const link of document.querySelectorAll('a[href^="#"]')) {
      expect(document.querySelector(link.getAttribute('href'))).not.toBeNull();
    }
    for (const link of document.querySelectorAll('a[href^="/"]')) {
      const path = link.getAttribute('href');
      const folders = ['(marketing)', '(product)', '(product)/(account)'];
      expect({ path, exists: folders.some((folder) => existsSync(`src/app/${folder}${path}/page.js`)) }).toEqual({ path, exists: true });
    }
  });

  test('names every figure with invented data as a sample', () => {
    render(<HomePage />);
    for (const figure of document.querySelectorAll('figure')) expect(figure).toHaveTextContent(/sample|simulation/i);
  });
});

describe('hero run', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('goes through all steps once and stops', () => {
    render(<HeroRun />);
    for (let i = 0; i < HERO_STEPS.length + 2; i += 1) act(() => jest.advanceTimersByTime(1900));
    expect(screen.getByRole('button', { name: /Succeeded/, pressed: true })).toBeInTheDocument();
    expect(jest.getTimerCount()).toBe(0);
  });

  test('a chosen step stays, and shows its data', () => {
    render(<HeroRun />);
    fireEvent.click(screen.getByRole('button', { name: /get_customer/ }));
    act(() => jest.advanceTimersByTime(10_000));
    expect(screen.getByRole('button', { name: /get_customer/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('region', { name: 'get_customer' })).toHaveTextContent('Mara Lindt');
  });

  test('without motion it starts at the end', () => {
    window.matchMedia = () => ({ matches: true });
    render(<HeroRun />);
    act(() => jest.advanceTimersByTime(1));
    expect(screen.getByRole('button', { name: /Succeeded/, pressed: true })).toBeInTheDocument();
    delete window.matchMedia;
  });
});

test('the amount decides the branch', () => {
  render(<BranchDemo />);
  const slider = screen.getByRole('slider', { name: 'Order total' });
  const steps = () => document.querySelector('figure').textContent;
  expect(steps()).toMatch(/open_reviewPOST \/reviewsSucceeded.*create_invoicePOST \/invoicesSkipped/);
  // The limit itself is not more than the limit.
  fireEvent.change(slider, { target: { value: '1000' } });
  expect(steps()).toMatch(/open_reviewPOST \/reviewsSkipped.*create_invoicePOST \/invoicesSucceeded/);
});

describe('queue simulation', () => {
  test('finishes every job, and never runs more than the worker allows', () => {
    let queue = createQueue(8);
    for (let i = 0; i < 40; i += 1) {
      queue = reduceQueue(queue, 'tick');
      expect(count(queue, 'running')).toBeLessThanOrEqual(CONCURRENCY);
      expect(queue.jobs).toHaveLength(8);
    }
    expect(count(queue, 'done')).toBe(8);
    expect(queue.jobs.filter(({ attempt }) => attempt === 2).map(({ number }) => number)).toEqual([4, 8]);
    expect(isIdle(queue)).toBe(true);
  });

  test('without a worker jobs wait, and continue afterwards', () => {
    let queue = reduceQueue(run(createQueue(6), 1), 'toggle');
    queue = run(reduceQueue(queue, 'add'), 20);
    expect(count(queue, 'running')).toBe(0);
    expect(count(queue, 'waiting')).toBe(8);
    expect(isIdle(queue)).toBe(true);
    queue = run(reduceQueue(queue, 'toggle'), 60);
    expect(isIdle(queue) && count(queue, 'waiting')).toBe(0);
  });
});

test('choosing a run shows its steps', async () => {
  render(<MonitorDemo />);
  expect(screen.getByText('UPSTREAM_REJECTED')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /14:31:51/ }));
  expect(screen.queryByText('UPSTREAM_REJECTED')).not.toBeInTheDocument();
});

test('the menu opens, closes with Escape and returns focus', async () => {
  render(<SiteHeader />);
  const button = screen.getByRole('button', { name: 'Product' });
  await userEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(within(document.getElementById('product-menu')).getAllByRole('link')).toHaveLength(4);
  await userEvent.keyboard('{Escape}');
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(button).toHaveFocus();
});

test('search engines get the website and not the application', () => {
  const paths = sitemap().map(({ url }) => new URL(url).pathname);
  expect(paths).toContain('/features/monitoring');
  expect(paths).not.toContain('/contact');
  expect(paths.some((path) => path.startsWith('/o/'))).toBe(false);
  expect(robots().rules.disallow).toContain('/o/');
});

test('the workflow on the website follows the rules of the editor', () => {
  const [condition] = DEFINITION.steps;
  const problems = [condition, ...condition.then].flatMap((step) => checkStep({ onError: 'stop', ...step }) ?? []);
  expect(problems).toEqual([]);
});

describe('globe', () => {
  const dotsOf = (frame) => frame.layers.join('').split('h0').length - 1;

  test('shows only what is on the near side', () => {
    const frame = frameOf(0, 0);
    expect(dotsOf(frame)).toBeGreaterThan(200);
    for (const [, x, y] of frame.layers.join('').matchAll(/M(-?[\d.]+) (-?[\d.]+)h0/g)) {
      expect(Math.hypot(x, y)).toBeLessThanOrEqual(RADIUS + 0.2);
    }
    expect(frameOf(0, 0).places.filter((place) => place.isVisible).length).toBeGreaterThan(frameOf(180, 0).places.filter((place) => place.isVisible).length);
  });

  test('the event goes from each place to the next, and round again', () => {
    PLACES.forEach((_, index) => {
      const { active, head, places } = frameOf(10, index + PLACES.length);
      expect(active).toBe(index);
      expect(head.x).toBeCloseTo(places[index].x, 5);
      expect(head.y).toBeCloseTo(places[index].y, 5);
    });
  });

  test('can be paused, and is hidden from screen readers', async () => {
    const { container } = render(<Globe />);
    expect(container.querySelector('svg.globe')).toHaveAttribute('aria-hidden', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Pause the animation' }));
    expect(screen.getByRole('button', { name: 'Continue the animation' })).toBeInTheDocument();
  });
});

test.each(Object.entries(scenes))('%s is decoration and has valid shapes', (_, Scene) => {
  const { container } = render(<Scene />);
  expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
  expect(container.innerHTML).not.toMatch(/NaN|undefined/);
});
