import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ProgressBar } from './ProgressBar'
import { StarRating } from './StarRating'

describe('StarRating', () => {
  it('offers five labelled stars in a named group and saves the chosen rating', async () => {
    const onRate = vi.fn()
    render(<StarRating value={null} busy={false} onRate={onRate} />)
    const group = screen.getByRole('group', { name: 'Your rating (1 to 5 stars)' })
    expect(group).toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(5)
    expect(screen.getByRole('radio', { name: '1 star' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save rating' })).toBeDisabled()
    await userEvent.click(screen.getByRole('radio', { name: '4 stars' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save rating' }))
    expect(onRate).toHaveBeenCalledWith(4)
  })

  it('moves between stars with the arrow keys without saving each step', async () => {
    const onRate = vi.fn()
    render(<StarRating value={2} busy={false} onRate={onRate} />)
    expect(screen.getByText('Your rating: 2 out of 5')).toBeInTheDocument()
    screen.getByRole('radio', { name: '2 stars' }).focus()
    await userEvent.keyboard('{ArrowRight}{ArrowRight}')
    expect(screen.getByRole('radio', { name: '4 stars' })).toBeChecked()
    expect(onRate).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Save rating' }))
    expect(onRate).toHaveBeenCalledWith(4)
  })

  it('is disabled while saving', () => {
    render(<StarRating value={3} busy onRate={vi.fn()} />)
    for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  })
})

describe('ProgressBar', () => {
  it('exposes the value and shows it as text', () => {
    render(<ProgressBar percent={45.4} />)
    const bar = screen.getByRole('progressbar', { name: 'Progress' })
    expect(bar).toHaveAttribute('aria-valuenow', '45')
    expect(screen.getByText('45% complete')).toBeInTheDocument()
  })
})
