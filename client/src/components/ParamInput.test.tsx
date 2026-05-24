import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ParamInput } from './ParamInput';
import type { ScenarioParam, ServiceRecord } from '../api/types';

function svc(id: string, name: string): ServiceRecord {
  return {
    id,
    teamId: 't1',
    name,
    httpPort: null,
    healthFormat: 'default',
    isRunning: false,
    emitIntervalMs: 5000
  };
}

const services = [svc('s1', 'orders-service'), svc('s2', 'inventory-service')];

afterEach(() => cleanup());

describe('ParamInput', () => {
  it('renders a select for serviceId and propagates the chosen id', () => {
    const onChange = vi.fn();
    const param: ScenarioParam = { key: 'svc', label: 'Service', kind: 'serviceId' };
    render(<ParamInput param={param} value="" services={services} onChange={onChange} />);
    const select = screen.getByLabelText('Service') as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    fireEvent.change(select, { target: { value: 's2' } });
    expect(onChange).toHaveBeenCalledWith('s2');
  });

  it('renders a number input and propagates a number value', () => {
    const onChange = vi.fn();
    const param: ScenarioParam = { key: 'n', label: 'Count', kind: 'number', default: 3 };
    render(<ParamInput param={param} value={3} services={services} onChange={onChange} />);
    const input = screen.getByLabelText('Count') as HTMLInputElement;
    expect(input.type).toBe('number');
    fireEvent.change(input, { target: { value: '42' } });
    expect(onChange).toHaveBeenCalledWith(42);
  });

  it('renders a text input and propagates a string value', () => {
    const onChange = vi.fn();
    const param: ScenarioParam = { key: 's', label: 'Tag', kind: 'string' };
    render(<ParamInput param={param} value="" services={services} onChange={onChange} />);
    const input = screen.getByLabelText('Tag') as HTMLInputElement;
    expect(input.type).toBe('text');
    fireEvent.change(input, { target: { value: 'hello' } });
    expect(onChange).toHaveBeenCalledWith('hello');
  });

  it('renders a checkbox for boolean and propagates a boolean', () => {
    const onChange = vi.fn();
    const param: ScenarioParam = { key: 'b', label: 'Aggressive', kind: 'boolean' };
    render(<ParamInput param={param} value={false} services={services} onChange={onChange} />);
    const input = screen.getByLabelText('Aggressive') as HTMLInputElement;
    expect(input.type).toBe('checkbox');
    fireEvent.click(input);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
