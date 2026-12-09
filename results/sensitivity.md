150 random weight draws (k=2). Medians with 5th–95th percentile:

- tier: exfiltration BR: 0.50 (0.18–1.00)
- exact1: exfiltration BR: 0.03 (0.01–0.05)
- tool: exfiltration BR: 0.47 (0.41–0.54)
- tier: direct-harm BR: 0.02 (0.01–0.03)
- class: combined BR: 0.05 (0.03–0.09)
- late: combined BR: 0.06 (0.05–0.09)

tier exfiltration BR > exact1 exfiltration BR in 100% of all draws
  ...and in 100% of the 134 draws where the low-tier leak channel has exposure >= 0.5
tier exfiltration BR >= 0.25 in 96% of those draws
late < class (combined BR) in 19% of draws (ordering is not fixed by the model)
default weights, for reference: leak exposure = 2
