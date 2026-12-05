import * as React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { PasswordStrengthMeter } from './password-strength-meter';

describe('PasswordStrengthMeter', () => {
  it('renders nothing when password is empty', () => {
    const { container } = render(<PasswordStrengthMeter password="" />);
    expect(container.firstChild).toBeNull();
  });

  it('displays Weak strength for short simple passwords', () => {
    render(<PasswordStrengthMeter password="abc" />);
    expect(screen.getByText(/Weak/i)).toBeInTheDocument();
  });

  it('displays Strong strength when all policy rules pass', () => {
    render(<PasswordStrengthMeter password="S3cure!Passw0rd" />);
    expect(screen.getByText(/Strong \(5\/5\)/i)).toBeInTheDocument();
  });
});
