import { fireEvent, render } from '@testing-library/react-native';

import { Button } from '../button';

describe('Button', () => {
  it('renders its title and handles presses', async () => {
    const onPress = jest.fn();
    const view = await render(<Button title="Create account" onPress={onPress} />);
    await fireEvent.press(view.getByRole('button'));
    expect(view.getByText('Create account')).toBeTruthy();
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('blocks presses and shows a spinner while loading', async () => {
    const onPress = jest.fn();
    const view = await render(<Button title="Sign in" loading onPress={onPress} />);
    await fireEvent.press(view.getByRole('button'));
    expect(onPress).not.toHaveBeenCalled();
    expect(view.queryByText('Sign in')).toBeNull();
  });

  it('exposes disabled state for accessibility', async () => {
    const view = await render(<Button title="Disabled" disabled onPress={() => {}} />);
    expect(view.getByRole('button').props.accessibilityState.disabled).toBe(true);
  });
});
