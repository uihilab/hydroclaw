---
name: piml-forecasting
description: Scaffolds and executes Physics-Informed Machine Learning models for hydrological forecasting.
version: 1.0

inputs:
  - id: training_data
    label: Training Data
    type: file
    required: true
    formats: [CSV, NetCDF, Pandas DataFrame]
    description: Hydrological variables including precipitation, evapotranspiration, and observed streamflow.

outputs:
  - id: trained_model
    label: Trained Model
    path: output/
    format: PyTorch
    description: The trained hybrid PINN model.

creates_directories:
  - output/

requires:
  skills: []
  packages: [torch, numpy, pandas, scipy]
  credentials: []
  system: []

handoff_to: []
---

## Skill Contract

### What this skill does
This skill builds and trains hybrid Physics-Informed Neural Networks that combine data-driven deep learning architectures with physical conservation laws for robust streamflow and hydrological forecasting.

### What you need before running this skill
1. Normalized input hydrological data (precipitation, evapotranspiration, streamflow).
2. Physical equations or constraints to enforce (e.g., water budget, mass balance).

### What this skill produces
- Generated PIML training scripts (Python format)
- Trained models (PyTorch format)

### Directory structure created
```
output/
```

### Passing output to the next skill
The trained models and predictions can be passed to analysis or publication skills.

# Physics-Informed Machine Learning (PIML) for Hydrology

A scalable skill teaching agents how to orchestrate, train, and execute hybrid Physics-Informed Machine Learning models for hydrological forecasting (e.g., streamflow prediction, groundwater modeling).

## When to use this skill

**Use this skill when:**
- Building predictive models that require adherence to physical conservation laws (e.g., mass balance, water budget).
- Forecasting streamflow or drought indicators where pure data-driven models (like LSTMs) lack generalizability.
- Integrating physical equations (like Muskingum routing or Penman-Monteith) into Neural Network loss functions.

**Key features:**
- **Hybrid Architecture:** Combines deep learning with physical differential equations.
- **Custom Loss Functions:** Agents scaffold training loops that penalize physical violations.

## Quick Start: Scaffold a PIML Loss Function

When agents generate PIML training code, the most critical component is the hybrid loss function. Agents should scaffold PyTorch models that incorporate physical constraints into the backward pass.

```python
import torch
import torch.nn as nn

class HydroPINN(nn.Module):
    def __init__(self, input_size, hidden_size):
        super(HydroPINN, self).__init__()
        self.lstm = nn.LSTM(input_size, hidden_size, batch_first=True)
        self.fc = nn.Linear(hidden_size, 1)  # Predicts Streamflow (Q)

    def forward(self, x):
        out, _ = self.lstm(x)
        q_pred = self.fc(out[:, -1, :])
        return q_pred

def physical_loss(q_pred, precip, evap, ds_dt_observed):
    """
    Custom Physics-Informed Loss Function.
    Enforces the water balance equation: dS/dt = P - E - Q
    """
    # Calculate physical mass balance
    # Expected change in storage based on prediction
    ds_dt_pred = precip - evap - q_pred
    
    # Penalize deviation from observed/expected physical storage changes
    physics_penalty = torch.mean((ds_dt_pred - ds_dt_observed)**2)
    return physics_penalty

def train_piml(model, dataloader, optimizer, epochs=10):
    mse_loss_fn = nn.MSELoss()
    alpha = 0.5 # Weight for physical penalty
    
    for epoch in range(epochs):
        for batch in dataloader:
            inputs, q_true, precip, evap, ds_dt = batch
            
            optimizer.zero_grad()
            q_pred = model(inputs)
            
            # 1. Data-driven Loss
            data_loss = mse_loss_fn(q_pred, q_true)
            
            # 2. Physics-Informed Loss
            phys_loss = physical_loss(q_pred, precip, evap, ds_dt)
            
            # 3. Total Loss
            total_loss = data_loss + (alpha * phys_loss)
            
            total_loss.backward()
            optimizer.step()
            
        print(f"Epoch {epoch} | Total Loss: {total_loss.item():.4f}")
```

## Agent Best Practices

1. **Mass Balance Enforcement:** Always ensure the generated models account for Precipitation (P), Evapotranspiration (E), and Streamflow (Q) when designing the physical penalty.
2. **Data Normalization:** Hydrological variables operate on vastly different scales. Ensure agents scaffold code that applies standard scalers (e.g., `StandardScaler`, `MinMaxScaler`) before passing tensors into the PIML architecture.
3. **Execution Environment:** Remind the user to run the heavy training epochs on a GPU-enabled node (`device = 'cuda' if torch.cuda.is_available() else 'cpu'`).
