import { act, fireEvent, render, screen } from '@testing-library/react';
import { SignupForm } from '@/components/auth/SignupForm';
import { EnhancedSearchBar } from '@/components/search/EnhancedSearchBar';
import { SearchFilters } from '@/components/search/SearchFilters';
import { StudiosList } from '@/components/search/StudiosList';
import { FilterDrawer } from '@/components/search/mobile/FilterDrawer';
import { AboutCollapsible } from '@/components/studio/profile/mobile/AboutCollapsible';
import { PREMIUM_PRICE_PER_YEAR } from '@/lib/membership-tiers';

jest.mock('@/lib/location', () => ({
  useUserLocation: () => ({ userLocation: null, requestPreciseLocation: jest.fn() }),
}));

const initialFilters = {
  location: 'London',
  lat: 51.5,
  lng: 0,
  studio_studio_types: [],
  studio_services: [],
  sortBy: 'name',
  sort_order: 'asc',
  radius: 10,
};

describe('studio search controls', () => {
  afterEach(() => jest.useRealTimers());

  it('labels both radius inputs independently and announces the nonlinear scale in miles', () => {
    render(<>
      <EnhancedSearchBar />
      <SearchFilters initialFilters={initialFilters} onSearch={jest.fn()} isMobileModalOpen />
    </>);
    const sliders = screen.getAllByRole('slider', { name: 'Search radius' });
    expect(sliders).toHaveLength(2);
    expect(sliders[0].id).not.toBe(sliders[1].id);
    expect(screen.getByRole('combobox', { name: /studio or username/i })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('combobox', { name: 'Location or postcode' })).toHaveAttribute('aria-expanded', 'false');
    for (const slider of sliders) {
      expect(slider).toHaveAttribute('aria-valuetext', '10 miles');
      for (const [position, spoken] of [[0, '1 mile'], [25, '5 miles'], [50, '10 miles'], [75, '25 miles'], [100, '50 miles']]) {
        fireEvent.change(slider, { target: { value: position } });
        expect(slider).toHaveAttribute('aria-valuetext', spoken);
      }
      fireEvent.keyDown(slider, { key: 'ArrowRight' });
      expect(slider).toHaveAttribute('aria-valuetext', '50 miles');
      fireEvent.change(slider, { target: { value: 0 } });
      fireEvent.keyDown(slider, { key: 'ArrowUp' });
      expect(slider).toHaveAttribute('aria-valuetext', '2 miles');
      fireEvent.keyDown(slider, { key: 'ArrowLeft' });
      expect(slider).toHaveAttribute('aria-valuetext', '1 mile');
    }
  });

  it('debounces desktop changes and does not replay an old radius after clearing', () => {
    jest.useFakeTimers();
    const onSearch = jest.fn();
    render(<SearchFilters initialFilters={initialFilters} onSearch={onSearch} />);
    const slider = screen.getByRole('slider');
    fireEvent.change(slider, { target: { value: 25 } });
    fireEvent.change(slider, { target: { value: 75 } });
    act(() => { jest.advanceTimersByTime(999); });
    expect(onSearch).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(1); });
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith({ ...initialFilters, radius: 25 });
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    act(() => { jest.advanceTimersByTime(1000); });
    expect(onSearch).toHaveBeenCalledTimes(2);
    expect(onSearch).toHaveBeenLastCalledWith(expect.objectContaining({ location: '', radius: 10 }));
    expect(onSearch.mock.calls[1][0]).not.toHaveProperty('lat');
  });

  it('defers mobile changes until Apply and preserves the selected type and coordinates', () => {
    jest.useFakeTimers();
    const onSearch = jest.fn();
    const onClose = jest.fn();
    render(<FilterDrawer isOpen initialFilters={initialFilters} onSearch={onSearch} onClose={onClose} />);
    expect(screen.getByRole('dialog', { name: 'Filter studios' })).toHaveFocus();
    const home = screen.getByRole('button', { name: /^Home\b/ });
    fireEvent.click(home);
    expect(home).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowUp' });
    act(() => { jest.advanceTimersByTime(1500); });
    expect(onSearch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(onSearch).toHaveBeenCalledWith({ ...initialFilters, radius: 11, studio_studio_types: ['HOME'] });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('applies pending filters once on Escape and returns focus to the opener', () => {
    const onSearch = jest.fn();
    const onClose = jest.fn();
    const drawer = (open: boolean) => <>
      <button>Open filters</button>
      <FilterDrawer isOpen={open} initialFilters={initialFilters} onSearch={onSearch} onClose={onClose} />
    </>;
    const { rerender } = render(drawer(false));
    const opener = screen.getByRole('button', { name: 'Open filters' });
    opener.focus();
    rerender(drawer(true));
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith({ ...initialFilters, radius: 9 });
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(drawer(false));
    expect(opener).toHaveFocus();
  });

  it('offers an unfiltered route when there are no results', () => {
    render(<StudiosList studios={[]} onLoadMore={jest.fn()} loadingMore={false}
      pagination={{ page: 1, totalCount: 0, limit: 30, totalPages: 0, hasNextPage: false, hasPrevPage: false }} />);
    expect(screen.getByRole('heading', { level: 2, name: 'No studios found' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Browse all studios' })).toHaveAttribute('href', '/studios');
  });
});

it('exposes profile headings and independently controlled disclosures', () => {
  render(<AboutCollapsible aboutMe="Narrator" studioTypes={['HOME']} equipmentList="Microphone" servicesOffered="Editing" />);
  expect(screen.getByRole('heading', { level: 2, name: 'About Me' })).toBeVisible();
  const button = screen.getByRole('button', { name: 'Equipment' });
  const content = screen.getByText('Microphone');
  expect(button).toHaveAttribute('aria-controls', content.id);
  expect(content).not.toBeVisible();
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(content).toBeVisible();
  expect(screen.getByText('Editing')).not.toBeVisible();
});

it('describes both plans without implying an immediate payment', async () => {
  render(<SignupForm />);
  expect(await screen.findByRole('button', { name: 'Continue' })).toBeVisible();
  expect(screen.getByText('Basic is free.').parentElement).toHaveTextContent(`Premium (${PREMIUM_PRICE_PER_YEAR})`);
  expect(screen.getByText(/no payment is needed now/i)).toBeVisible();
  expect(screen.getByText('Sign Up').closest('[aria-current="step"]')).not.toBeNull();
});
