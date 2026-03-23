FROM python:3.11

# Set the working directory
WORKDIR /app

# Copy the requirements file
COPY requirements.txt ./

# Install the dependencies
RUN pip install --no-cache-dir -r requirements.txt

# Copy the FastAPI app files
COPY . ./

# Specify the command to run the app with uvicorn
CMD ["uvicorn", "your_fastapi_app:app", "--host", "0.0.0.0", "--port", "8000"]